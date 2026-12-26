package expo.modules.yeongdudrivepicker

import android.accounts.Account
import android.app.Activity
import android.content.Intent
import android.net.Uri
import com.google.android.gms.auth.api.identity.AuthorizationRequest
import com.google.android.gms.auth.api.identity.AuthorizationResult
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.common.api.Scope
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

private const val AUDIO_MIMES = "audio/mpeg,audio/mp4,audio/flac,audio/x-flac,audio/wav,audio/x-wav,audio/aac,audio/ogg,audio/opus,audio/aiff,audio/x-aiff,application/ogg,application/octet-stream"

class YeongduDrivePickerModule : Module() {
  private val pendingSession = DrivePendingSession<Promise>()

  override fun definition() = ModuleDefinition {
    Name("YeongduDrivePicker")

    AsyncFunction("pick") { email: String, _: String, promise: Promise -> authorize(email, true, promise) }
    AsyncFunction("token") { email: String, promise: Promise -> authorize(email, false, promise) }

    // OPEN_DOCUMENT grants come from the system picker, independently of OAuth.
    AsyncFunction("documentPermissions") {
      val resolver = requireNotNull(appContext.reactContext).contentResolver
      resolver.persistedUriPermissions.filter { it.isReadPermission && isDriveDocument(it.uri) }.map { it.uri.toString() }
    }
    AsyncFunction("persistDocuments") { values: List<String> ->
      val resolver = requireNotNull(appContext.reactContext).contentResolver
      require(values.size <= DRIVE_DOCUMENT_MAX_BATCH)
      val uris = values.map { Uri.parse(it) }
      require(uris.all { isDriveDocument(it) })
      val existing = resolver.persistedUriPermissions.filter { it.isReadPermission }.map { it.uri.toString() }.toSet()
      val requested = values.distinct()
      var attemptedNew = 0
      try {
        return@AsyncFunction retainDocumentGrants(
          requested,
          readGrants = { resolver.persistedUriPermissions.filter { it.isReadPermission }.map { it.uri.toString() }.toSet() },
          take = {
            attemptedNew++
            resolver.takePersistableUriPermission(Uri.parse(it), Intent.FLAG_GRANT_READ_URI_PERMISSION)
          },
          release = { resolver.releasePersistableUriPermission(Uri.parse(it), Intent.FLAG_GRANT_READ_URI_PERMISSION) },
        )
      } catch (error: Exception) {
        if (isPersistedGrantLimitError(error, existing.size, attemptedNew)) {
          throw IllegalStateException("Android에서 유지할 수 있는 Google Drive 파일 권한 한도에 도달했습니다. 사용하지 않는 파일을 목록에서 정리한 뒤 다시 선택해 주세요.")
        }
        throw IllegalStateException("Google Drive 파일의 읽기 권한을 유지하지 못했습니다. 파일 앱에서 다시 선택해 주세요.")
      }
    }
    AsyncFunction("releaseDocuments") { values: List<String> ->
      val resolver = requireNotNull(appContext.reactContext).contentResolver
      require(values.size <= DRIVE_DOCUMENT_MAX_BATCH)
      val uniqueUris = values.distinct().map { Uri.parse(it) }
      require(uniqueUris.all { isDriveDocument(it) })
      val granted = resolver.persistedUriPermissions.filter { it.isReadPermission }.map { it.uri }.toSet()
      uniqueUris.forEach { uri ->
        if (uri in granted) {
          resolver.releasePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
      }
    }

    OnActivityResult { activity, result ->
      val promise = pendingSession.takeIfRequestCode(result.requestCode) ?: return@OnActivityResult
      if (result.resultCode != Activity.RESULT_OK || result.data == null) {
        promise.resolve(null)
      } else {
        try {
          finish(Identity.getAuthorizationClient(activity).getAuthorizationResultFromIntent(result.data), promise)
        } catch (_: Exception) {
          promise.reject("DRIVE_AUTHORIZATION_FAILED", "Google 파일 선택 결과를 확인하지 못했습니다. 다시 선택해 주세요.", null)
        }
      }
    }
    OnActivityDestroys {
      pendingSession.take()?.reject("DRIVE_ACTIVITY_CLOSED", "Google 인증 화면이 종료되었습니다. 다시 시도해 주세요.", null)
    }
    OnDestroy {
      pendingSession.destroy()?.reject("DRIVE_ACTIVITY_CLOSED", "Google 인증 화면이 종료되었습니다. 다시 시도해 주세요.", null)
    }
  }

  private fun isDriveDocument(uri: Uri): Boolean = isDriveDocumentParts(
    scheme = uri.scheme,
    authority = uri.authority,
    encodedPath = uri.encodedPath,
    fragment = uri.fragment,
    userInfo = uri.userInfo,
    port = uri.port,
    rawLength = uri.toString().length,
  )

  private fun authorize(email: String, picker: Boolean, promise: Promise) {
    val normalizedEmail = email.trim()
    if (normalizedEmail.isEmpty()) {
      promise.reject("DRIVE_INVALID_ACCOUNT", "Google 계정 정보를 확인할 수 없습니다. 다시 연결해 주세요.", null)
      return
    }
    val activity = appContext.currentActivity
    if (activity == null || activity.isFinishing || activity.isDestroyed) {
      promise.reject("DRIVE_NO_ACTIVITY", "Google 인증 화면을 열 수 없습니다.", null)
      return
    }
    activity.runOnUiThread {
      if (activity.isFinishing || activity.isDestroyed || pendingSession.isDestroyed()) {
        promise.reject("DRIVE_NO_ACTIVITY", "Google 인증 화면을 열 수 없습니다.", null)
        return@runOnUiThread
      }
      val requestCode = pendingSession.begin(promise)
      if (requestCode == null) {
        promise.reject("DRIVE_IN_PROGRESS", "Google 인증 창을 먼저 닫아 주세요.", null)
        return@runOnUiThread
      }
      try {
        val builder = AuthorizationRequest.builder()
          .setAccount(Account(normalizedEmail, "com.google"))
          .setRequestedScopes(listOf(Scope(DRIVE_SCOPE)))
          .setOptOutIncludingGrantedScopes(true)
        if (picker) {
          builder.setPrompt(AuthorizationRequest.Prompt.CONSENT)
            .addResourceParameter(AuthorizationRequest.ResourceParameter.PICKER_OAUTH_TRIGGER, "true")
            .addResourceParameter(AuthorizationRequest.ResourceParameter.PICKER_ALLOW_MULTIPLE, "true")
            .addResourceParameter(AuthorizationRequest.ResourceParameter.PICKER_MIMETYPES, AUDIO_MIMES)
        }
        Identity.getAuthorizationClient(activity).authorize(builder.build())
          .addOnSuccessListener { result ->
            if (!pendingSession.isCurrent(promise)) {
              return@addOnSuccessListener
            }
            if (result.hasResolution()) {
              if (!picker) {
                fail(promise, "Google 파일 접근 권한을 다시 승인해 주세요. 설정에서 다시 연결해 주세요.")
                return@addOnSuccessListener
              }
              try {
                val intent = result.pendingIntent ?: throw IllegalStateException()
                activity.startIntentSenderForResult(intent.intentSender, requestCode, null, 0, 0, 0)
              } catch (_: Exception) {
                fail(promise, "Google 음악 파일 선택 화면을 열지 못했습니다.")
              }
            } else {
              val settled = pendingSession.takeIfCurrent(promise) ?: return@addOnSuccessListener
              finish(result, settled)
            }
          }
          .addOnFailureListener {
            fail(promise, "Google 파일 접근을 승인하지 못했습니다. Google Play 서비스와 연결 설정을 확인해 주세요.")
          }
      } catch (_: Exception) {
        fail(promise, "Google 파일 접근 요청을 시작하지 못했습니다. 다시 시도해 주세요.")
      }
    }
  }

  private fun finish(result: AuthorizationResult, promise: Promise) {
    val token = result.accessToken
    if (token.isNullOrBlank()) {
      promise.reject("DRIVE_AUTHORIZATION_FAILED", "Google Drive 접근 토큰을 발급받지 못했습니다. 다시 연결해 주세요.", null)
      return
    }
    if (!hasDriveFileGrant(result.grantedScopes)) {
      promise.reject("DRIVE_AUTHORIZATION_FAILED", "Google Drive의 선택한 파일 권한을 확인할 수 없습니다. 다시 연결해 주세요.", null)
      return
    }
    val ids = parsePickedFileIds(result.tokenResponseParams?.getString("picked_file_ids"))
    promise.resolve(mapOf("accessToken" to token, "fileIds" to ids, "scopes" to result.grantedScopes))
  }

  private fun fail(promise: Promise, message: String) {
    val active = pendingSession.takeIfCurrent(promise) ?: return
    active.reject("DRIVE_AUTHORIZATION_FAILED", message, null)
  }
}
