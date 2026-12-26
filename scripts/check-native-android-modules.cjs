/* global __dirname */
// Compiles and tests Android native helper policies (LoudnessPolicy.kt,
// DrivePickerHelpers.kt, DriveDocumentGrants.kt, DriveScopes.kt) and verifies
// production YeongduLoudnessModule.kt & YeongduDrivePickerModule.kt compile
// cleanly against the installed Android SDK android.jar + minimal stubs.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const cache = path.join(process.env.GRADLE_USER_HOME || path.join(os.homedir(), '.gradle'), 'caches/modules-2/files-2.1');
const sdk = process.env.ANDROID_HOME || path.join(os.homedir(), 'AppData/Local/Android/Sdk');

function latestVersion(group, artifact) {
  const dir = path.join(cache, group, artifact);
  assert(fs.existsSync(dir), `Missing Gradle cache dir: ${dir}`);
  const versions = fs.readdirSync(dir).filter((v) => fs.statSync(path.join(dir, v)).isDirectory()).sort().reverse();
  assert(versions.length > 0, `No cached versions for ${group}:${artifact}`);
  return versions[0];
}

function findJar(group, artifact, preferredVersion) {
  const version = preferredVersion || latestVersion(group, artifact);
  const dir = path.join(cache, group, artifact, version);
  for (const hash of fs.readdirSync(dir)) {
    const folder = path.join(dir, hash);
    if (!fs.statSync(folder).isDirectory()) {
      continue;
    }
    const jar = fs.readdirSync(folder).find((name) => name.endsWith('.jar') && !name.endsWith('-sources.jar') && !name.endsWith('-javadoc.jar'));
    if (jar) {
      return path.join(folder, jar);
    }
  }
  throw new Error(`Missing cached jar for ${group}:${artifact}@${version}`);
}

const kotlinVer = '2.2.21';
const compilerJars = [
  findJar('org.jetbrains.kotlin', 'kotlin-compiler-embeddable', kotlinVer),
  findJar('org.jetbrains.kotlin', 'kotlin-stdlib', kotlinVer),
  findJar('org.jetbrains.kotlin', 'kotlin-script-runtime', kotlinVer),
  findJar('org.jetbrains.kotlin', 'kotlin-reflect', kotlinVer),
  findJar('org.jetbrains.kotlinx', 'kotlinx-coroutines-core-jvm'),
  findJar('org.jetbrains', 'annotations'),
];
const stdlibJar = compilerJars[1];
const junitJar = findJar('junit', 'junit', '4.13.2');
const hamcrestJar = findJar('org.hamcrest', 'hamcrest-core', '1.3');

const platforms = path.join(sdk, 'platforms');
const androidJar = fs.readdirSync(platforms).sort().reverse()
  .map((v) => path.join(platforms, v, 'android.jar'))
  .find((p) => fs.existsSync(p));
assert(androidJar, 'Android SDK android.jar not found');

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'yd-android-native-test-'));
const classes = path.join(temp, 'classes');
const stubsOut = path.join(temp, 'stubs');
const moduleOut = path.join(temp, 'modules');
fs.mkdirSync(classes);
fs.mkdirSync(stubsOut);
fs.mkdirSync(moduleOut);

function write(name, content) {
  const file = path.join(temp, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  return file;
}

function run(cmd, args) {
  const res = spawnSync(cmd, args, { encoding: 'utf8', timeout: 120000 });
  if (res.error) {
    throw res.error;
  }
  assert.equal(res.status, 0, `${cmd} failed:\n${res.stdout}\n${res.stderr}`);
  if (res.stdout) {
    process.stdout.write(res.stdout);
  }
}

function kotlinc(classpath, outDir, sources) {
  run('java', [
    '-cp', compilerJars.join(path.delimiter),
    'org.jetbrains.kotlin.cli.jvm.K2JVMCompiler',
    '-no-stdlib', '-no-reflect', '-jvm-target', '17',
    '-classpath', classpath.join(path.delimiter),
    '-d', outDir,
    ...sources,
  ]);
}

try {
  // 1. Minimal AudioFormat constant stub for pure JVM unit test
  const audioFormatStub = write('AudioFormatStub.kt', `package android.media
object AudioFormat {
  const val ENCODING_PCM_16BIT = 2
  const val ENCODING_PCM_FLOAT = 4
}`);

  const unitTests = write('NativeHelpersTest.kt', `package expo.modules.yeongdunative
import android.media.AudioFormat
import expo.modules.yeongdudrivepicker.*
import expo.modules.yeongduloudness.*
import org.junit.Assert.*
import org.junit.Test
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.file.Files
import java.util.concurrent.atomic.AtomicInteger

class NativeHelpersTest {
  @Test fun selectsAudioTrackWithEmbeddedCoverArt() {
    val tracks = listOf(
      TrackDescriptor(0, "image/jpeg", false),
      TrackDescriptor(1, "audio/mpeg", true),
    )
    assertEquals(1, selectAudioTrack(tracks))
  }

  @Test fun selectsUniqueDefaultAmongMultipleAudioTracksAndRejectsAmbiguous() {
    assertEquals(1, selectAudioTrack(listOf(
      TrackDescriptor(0, "audio/mp4a-latm", false),
      TrackDescriptor(1, "audio/mp4a-latm", true),
    )))
    assertEquals(-1, selectAudioTrack(listOf(
      TrackDescriptor(0, "audio/mp4a-latm", false),
      TrackDescriptor(1, "audio/mp4a-latm", false),
    )))
    assertEquals(-1, selectAudioTrack(listOf(TrackDescriptor(0, "video/mp4", true))))
  }

  @Test fun validatesPcmOffsetLimitAndChunking() {
    val buf = ByteBuffer.allocateDirect(64).order(ByteOrder.nativeOrder())
    buf.putShort(0, 1000) // garbage before offset
    buf.putShort(4, 16384)
    buf.putShort(6, -16384)
    buf.putShort(8, 32767)
    buf.putShort(10, 0)
    buf.putShort(12, 9999) // garbage after limit
    buf.position(32)
    buf.limit(36)
    val dst = FloatArray(4)
    val captured = mutableListOf<Float>()
    val frames = extractPcmSamples(buf, 4, 8, AudioFormat.ENCODING_PCM_16BIT, 2, dst) { count ->
      assertEquals(0, count % 2)
      for (i in 0 until count) captured.add(dst[i])
      true
    }
    assertEquals(2L, frames)
    assertEquals(0.5f, captured[0], 1e-4f)
    assertEquals(-0.5f, captured[1], 1e-4f)
    assertThrows(IllegalArgumentException::class.java) {
      extractPcmSamples(buf, 60, 8, AudioFormat.ENCODING_PCM_16BIT, 2, dst) { true }
    }
    assertThrows(IllegalArgumentException::class.java) {
      extractPcmSamples(buf, 0, 3, AudioFormat.ENCODING_PCM_16BIT, 2, dst) { true }
    }
  }

  @Test fun extractsFloatPcmAndRejectsFailingConsumer() {
    val buf = ByteBuffer.allocate(16).order(ByteOrder.nativeOrder())
    buf.putFloat(0, 0.25f)
    buf.putFloat(4, -0.75f)
    buf.putFloat(8, 0.5f)
    buf.putFloat(12, 0.0f)
    val dst = FloatArray(3) // forces whole-frame chunk of 2 for stereo
    val counts = mutableListOf<Int>()
    val frames = extractPcmSamples(buf, 0, 16, AudioFormat.ENCODING_PCM_FLOAT, 2, dst) { count ->
      counts.add(count)
      true
    }
    assertEquals(2L, frames)
    assertEquals(listOf(2, 2), counts)
    assertThrows(IllegalArgumentException::class.java) {
      extractPcmSamples(buf, 0, 16, AudioFormat.ENCODING_PCM_FLOAT, 2, dst) { false }
    }
  }

  @Test fun validatesVbrAndTruncatedDurations() {
    assertTrue(validateDecodedDuration("audio/mpeg", 180.0, 210.0, true))
    assertFalse(validateDecodedDuration("audio/mpeg", 180.0, 210.0, false))
    assertFalse(validateDecodedDuration("audio/mpeg", 0.2, 0.2, true))
    assertTrue(validateDecodedDuration("audio/flac", 100.5, 100.0, true))
    assertFalse(validateDecodedDuration("audio/flac", 60.0, 100.0, true))
    assertTrue(validateDecodedDuration("audio/mp4a-latm", 10.0, null, true))
  }

  @Test fun enforcesCanonicalLoudnessFilePaths() {
    val base = Files.createTempDirectory("yd-roots-").toFile()
    val allowed = File(base, "local-music").apply { mkdirs() }
    val other = File(base, "other").apply { mkdirs() }
    val good = File(allowed, "song.flac").apply { writeText("ok") }
    val outside = File(other, "secret.flac").apply { writeText("no") }
    val traversal = File(allowed, "../other/secret.flac")
    try {
      assertTrue(isAllowedLoudnessFile(good, listOf(allowed)))
      assertFalse(isAllowedLoudnessFile(outside, listOf(allowed)))
      assertFalse(isAllowedLoudnessFile(traversal, listOf(allowed)))
      assertFalse(isAllowedLoudnessFile(allowed, listOf(allowed)))
    } finally {
      base.deleteRecursively()
    }
  }

  @Test fun jobRegistryIsMonotonicAndDestroyBlocksNewJobs() {
    val reg = LoudnessJobRegistry()
    val cancelled = AtomicInteger(0)
    assertTrue(reg.register { cancelled.incrementAndGet() })
    reg.cancel(5)
    reg.cancel(2) // must not regress watermark
    assertTrue(reg.isCancelled(4))
    assertTrue(reg.isCancelled(5))
    assertFalse(reg.isCancelled(6))
    reg.destroy()
    assertEquals(1, cancelled.get())
    assertTrue(reg.isCancelled(100))
    assertFalse(reg.register { cancelled.incrementAndGet() })
  }

  @Test fun drivePickerHelpersValidateIdsUrisSessionAndGrantLimit() {
    assertEquals(listOf("id1", "id2"), parsePickedFileIds(" id1 , , id2, id1 ,"))
    assertEquals(emptyList<String>(), parsePickedFileIds(null))
    assertTrue(isDriveDocumentParts("content", "com.google.android.apps.docs.storage", "/document/abc", null, null, -1, 60))
    assertFalse(isDriveDocumentParts("content", "com.google.android.apps.docs.storage", "/document/../x", null, null, -1, 60))
    assertFalse(isDriveDocumentParts("content", "evil.example", "/document/abc", null, null, -1, 60))
    assertFalse(isDriveDocumentParts("content", "com.google.android.apps.docs.storage", "/document/abc", "frag", null, -1, 60))
    assertFalse(isDriveDocumentParts("content", "com.google.android.apps.docs.storage", "/document/abc", null, "user", -1, 60))
    assertTrue(isPersistedGrantLimitError(SecurityException("Too many persistable grants"), 10, 1))
    assertTrue(isPersistedGrantLimitError(SecurityException("denied"), 128, 1))
    assertFalse(isPersistedGrantLimitError(SecurityException("denied"), 2, 1))

    val session = DrivePendingSession<String>()
    val code = session.begin("p1")
    assertNotNull(code)
    assertNull(session.begin("p2"))
    assertNull(session.takeIfRequestCode(code!! + 1))
    assertEquals("p1", session.takeIfRequestCode(code))
    assertNull(session.take())
    assertNotNull(session.begin("p3"))
    assertEquals("p3", session.destroy())
    assertNull(session.begin("p4"))
    assertTrue(session.isDestroyed())
  }
}`);

  const helperSources = [
    path.join(root, 'modules/yeongdu-loudness/android/src/main/java/expo/modules/yeongduloudness/LoudnessPolicy.kt'),
    path.join(root, 'modules/yeongdu-drive-picker/android/src/main/java/expo/modules/yeongdudrivepicker/DriveDocumentGrants.kt'),
    path.join(root, 'modules/yeongdu-drive-picker/android/src/main/java/expo/modules/yeongdudrivepicker/DriveScopes.kt'),
    path.join(root, 'modules/yeongdu-drive-picker/android/src/main/java/expo/modules/yeongdudrivepicker/DrivePickerHelpers.kt'),
  ];
  const existingTests = [
    path.join(root, 'modules/yeongdu-drive-picker/android/src/test/java/expo/modules/yeongdudrivepicker/DriveDocumentGrantsTest.kt'),
    path.join(root, 'modules/yeongdu-drive-picker/android/src/test/java/expo/modules/yeongdudrivepicker/DriveScopesTest.kt'),
  ];
  kotlinc([stdlibJar, junitJar, hamcrestJar], classes, [audioFormatStub, ...helperSources, ...existingTests, unitTests]);
  run('java', [
    '-cp', [classes, stdlibJar, junitJar, hamcrestJar].join(path.delimiter),
    'org.junit.runner.JUnitCore',
    'expo.modules.yeongdudrivepicker.DriveDocumentGrantsTest',
    'expo.modules.yeongdudrivepicker.DriveScopesTest',
    'expo.modules.yeongdunative.NativeHelpersTest',
  ]);
  console.log('PASS: Android native helper & Drive Picker JUnit tests passed.');

  // 2. Compile production YeongduLoudnessModule.kt and YeongduDrivePickerModule.kt
  // against the REAL Android SDK android.jar + minimal Expo / Play Services stubs.
  const expoStubs = write('ExpoStubs.kt', `package expo.modules.kotlin
interface Promise {
  fun resolve(value: Any?)
  fun reject(code: String, message: String?, cause: Throwable?)
}
class AppContext {
  val reactContext: android.content.Context? = null
  val currentActivity: android.app.Activity? = null
}`);
  const expoModuleStubs = write('ExpoModuleStubs.kt', `package expo.modules.kotlin.modules
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.Promise
import android.app.Activity
import android.content.Intent
class ActivityResult(val requestCode: Int, val resultCode: Int, val data: Intent?)
open class Module {
  open val appContext: AppContext = AppContext()
  open fun definition(): ModuleDefinition = ModuleDefinition {}
}
class ModuleDefinitionBuilder {
  fun Name(name: String) {}
  fun OnDestroy(body: () -> Unit) {}
  fun OnActivityDestroys(body: () -> Unit) {}
  fun OnActivityResult(body: (Activity, ActivityResult) -> Unit) {}
  fun Function(name: String, body: () -> Any?) {}
  @JvmName("fn1")
  inline fun <reified P0, R> Function(name: String, body: (P0) -> R) {}
  fun AsyncFunction(name: String, body: () -> Any?) {}
  @JvmName("asyncFn1")
  inline fun <reified P0, R> AsyncFunction(name: String, body: (P0) -> R) {}
  @JvmName("asyncFn1Promise")
  inline fun <reified P0> AsyncFunction(name: String, body: (P0, Promise) -> Unit) {}
  @JvmName("asyncFn2Promise")
  inline fun <reified P0, reified P1> AsyncFunction(name: String, body: (P0, P1, Promise) -> Unit) {}
}
class ModuleDefinition(block: ModuleDefinitionBuilder.() -> Unit) {
  init { ModuleDefinitionBuilder().block() }
}`);
  const gmsStubs = write('GmsStubs.kt', `package com.google.android.gms.common.api
class Scope(val scopeUri: String)`);
  const gmsAuthStubs = write('GmsAuthStubs.kt', `package com.google.android.gms.auth.api.identity
import android.accounts.Account
import android.app.Activity
import android.app.PendingIntent
import android.content.Intent
import android.os.Bundle
import com.google.android.gms.common.api.Scope
class AuthorizationResult {
  val accessToken: String? = null
  val grantedScopes: List<String> = emptyList()
  val tokenResponseParams: Bundle? = null
  val pendingIntent: PendingIntent? = null
  fun hasResolution(): Boolean = false
}
class AuthorizationRequest {
  enum class Prompt { CONSENT }
  enum class ResourceParameter { PICKER_OAUTH_TRIGGER, PICKER_ALLOW_MULTIPLE, PICKER_MIMETYPES }
  class Builder {
    fun setAccount(account: Account): Builder = this
    fun setRequestedScopes(scopes: List<Scope>): Builder = this
    fun setOptOutIncludingGrantedScopes(value: Boolean): Builder = this
    fun setPrompt(prompt: Prompt): Builder = this
    fun addResourceParameter(param: ResourceParameter, value: String): Builder = this
    fun build(): AuthorizationRequest = AuthorizationRequest()
  }
  companion object { fun builder(): Builder = Builder() }
}
class AuthTask {
  fun addOnSuccessListener(cb: (AuthorizationResult) -> Unit): AuthTask = this
  fun addOnFailureListener(cb: (Exception) -> Unit): AuthTask = this
}
class AuthorizationClient {
  fun authorize(req: AuthorizationRequest): AuthTask = AuthTask()
  fun getAuthorizationResultFromIntent(intent: Intent?): AuthorizationResult = AuthorizationResult()
}
object Identity {
  fun getAuthorizationClient(activity: Activity): AuthorizationClient = AuthorizationClient()
}`);

  kotlinc([stdlibJar, androidJar], stubsOut, [expoStubs, expoModuleStubs, gmsStubs, gmsAuthStubs]);
  kotlinc(
    [stdlibJar, androidJar, stubsOut],
    moduleOut,
    [
      ...helperSources,
      path.join(root, 'modules/yeongdu-loudness/android/src/main/java/expo/modules/yeongduloudness/YeongduLoudnessModule.kt'),
      path.join(root, 'modules/yeongdu-drive-picker/android/src/main/java/expo/modules/yeongdudrivepicker/YeongduDrivePickerModule.kt'),
    ],
  );
  console.log('PASS: production YeongduLoudnessModule.kt and YeongduDrivePickerModule.kt compile cleanly against real Android SDK android.jar.');
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
