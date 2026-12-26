package expo.modules.yeongdudrivepicker

internal val DRIVE_DOCUMENT_AUTHORITIES = setOf(
  "com.google.android.apps.docs.storage",
  "com.google.android.apps.docs.storage.legacy",
)

internal const val DRIVE_DOCUMENT_MAX_BATCH = 10000

internal fun parsePickedFileIds(raw: String?): List<String> {
  if (raw.isNullOrEmpty()) {
    return emptyList()
  }
  val seen = LinkedHashSet<String>()
  for (part in raw.split(',')) {
    val trimmed = part.trim()
    if (trimmed.isNotEmpty()) {
      seen.add(trimmed)
    }
  }
  return seen.toList()
}

internal fun isDriveDocumentParts(
  scheme: String?,
  authority: String?,
  encodedPath: String?,
  fragment: String?,
  userInfo: String?,
  port: Int,
  rawLength: Int,
): Boolean {
  if (rawLength <= 0 || rawLength > 8192) {
    return false
  }
  if (scheme != "content" || authority !in DRIVE_DOCUMENT_AUTHORITIES) {
    return false
  }
  if (fragment != null || userInfo != null || port != -1) {
    return false
  }
  if (encodedPath == null || !encodedPath.startsWith("/document/") || encodedPath == "/document/") {
    return false
  }
  val segments = encodedPath.split('/')
  if (segments.any { it == ".." }) {
    return false
  }
  return true
}

internal fun isPersistedGrantLimitError(
  error: Throwable,
  existingCount: Int,
  addedCount: Int,
): Boolean {
  if (error !is SecurityException || addedCount <= 0) {
    return false
  }
  val message = error.message.orEmpty().lowercase()
  if ("maximum" in message || "limit" in message || "too many" in message || "persistable" in message) {
    return true
  }
  // Android enforces a per-app persisted URI permission cap (128 on API <= 29, 512 on API 30+).
  return existingCount + addedCount > 128
}

internal class DrivePendingSession<T : Any> {
  private val lock = Any()
  private var current: T? = null
  private var requestCode: Int = 63000
  private var destroyed: Boolean = false

  fun begin(token: T): Int? {
    synchronized(lock) {
      if (destroyed || current != null) {
        return null
      }
      current = token
      requestCode = 63000 + (requestCode - 62999) % 1000
      return requestCode
    }
  }

  fun isDestroyed(): Boolean = synchronized(lock) { destroyed }

  fun isCurrent(token: T): Boolean = synchronized(lock) { current === token }

  fun matchesRequestCode(code: Int): Boolean = synchronized(lock) {
    current != null && requestCode == code
  }

  fun takeIfCurrent(token: T): T? = synchronized(lock) {
    if (current !== token) {
      return@synchronized null
    }
    current = null
    token
  }

  fun takeIfRequestCode(code: Int): T? = synchronized(lock) {
    val active = current ?: return@synchronized null
    if (requestCode != code) {
      return@synchronized null
    }
    current = null
    active
  }

  fun take(): T? = synchronized(lock) {
    val active = current
    current = null
    active
  }

  fun destroy(): T? = synchronized(lock) {
    destroyed = true
    val active = current
    current = null
    active
  }
}
