package expo.modules.yeongduloudness

import android.media.AudioFormat
import java.io.File
import java.io.IOException
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.abs

internal data class TrackDescriptor(
  val index: Int,
  val mime: String?,
  val isDefault: Boolean = false,
)

internal fun selectAudioTrack(tracks: List<TrackDescriptor>): Int {
  val audioTracks = tracks.filter { it.mime?.startsWith("audio/") == true }
  if (audioTracks.isEmpty()) {
    return -1
  }
  if (audioTracks.size == 1) {
    return audioTracks[0].index
  }
  val defaultTracks = audioTracks.filter { it.isDefault }
  return if (defaultTracks.size == 1) defaultTracks[0].index else -1
}

internal fun isAllowedLoudnessFile(file: File, allowedRoots: List<File>): Boolean {
  val canonicalFile = try {
    file.canonicalFile
  } catch (_: IOException) {
    return false
  }
  if (!canonicalFile.isFile) {
    return false
  }
  val parent = canonicalFile.parentFile ?: return false
  return allowedRoots.any { root ->
    try {
      parent == root.canonicalFile
    } catch (_: IOException) {
      false
    }
  }
}

internal fun validateDecodedDuration(
  mime: String,
  decodedDuration: Double,
  declaredDuration: Double?,
  inputEnded: Boolean,
): Boolean {
  if (!inputEnded || !decodedDuration.isFinite() || decodedDuration !in 0.4..3600.0) {
    return false
  }
  if (declaredDuration == null || !declaredDuration.isFinite() || declaredDuration <= 0.0) {
    return true
  }
  // Unindexed VBR MP3 files frequently report an inaccurate container duration
  // derived from the first frame bitrate; rely on EOF + decoded bounds for MP3.
  if (mime == "audio/mpeg") {
    return true
  }
  val tolerance = maxOf(2.0, declaredDuration * 0.05)
  return abs(decodedDuration - declaredDuration) <= tolerance
}

internal fun extractPcmSamples(
  buffer: ByteBuffer,
  offset: Int,
  size: Int,
  encoding: Int,
  channels: Int,
  dst: FloatArray,
  onChunk: (Int) -> Boolean,
): Long {
  require(offset >= 0 && size >= 0)
  require(offset.toLong() + size.toLong() <= buffer.capacity().toLong())
  require(channels in 1..2)
  require(encoding == AudioFormat.ENCODING_PCM_16BIT || encoding == AudioFormat.ENCODING_PCM_FLOAT)
  val width = if (encoding == AudioFormat.ENCODING_PCM_FLOAT) 4 else 2
  val frameBytes = channels * width
  require(size % frameBytes == 0)
  if (size == 0) {
    return 0L
  }
  val maxSamples = (dst.size / channels) * channels
  require(maxSamples > 0)

  val slice = buffer.duplicate().order(ByteOrder.nativeOrder())
  slice.clear()
  slice.position(offset)
  slice.limit(offset + size)

  var frames = 0L
  while (slice.hasRemaining()) {
    val availableSamples = slice.remaining() / width
    val count = minOf(availableSamples, maxSamples)
    if (width == 4) {
      for (i in 0 until count) {
        dst[i] = slice.float
      }
    } else {
      for (i in 0 until count) {
        dst[i] = slice.short / 32768f
      }
    }
    require(onChunk(count))
    frames += (count / channels).toLong()
  }
  return frames
}

internal class LoudnessJobRegistry {
  private val lock = Any()
  private var destroyed = false
  private var cancelledWatermark = 0
  private val pending = mutableSetOf<() -> Unit>()

  fun cancel(id: Int) {
    synchronized(lock) {
      if (id > cancelledWatermark) {
        cancelledWatermark = id
      }
    }
  }

  fun isCancelled(id: Int): Boolean {
    synchronized(lock) {
      return destroyed || id <= 0 || id <= cancelledWatermark
    }
  }

  fun register(onCancel: () -> Unit): Boolean {
    synchronized(lock) {
      if (destroyed) {
        return false
      }
      pending.add(onCancel)
      return true
    }
  }

  fun unregister(onCancel: () -> Unit) {
    synchronized(lock) {
      pending.remove(onCancel)
    }
  }

  fun destroy() {
    val callbacks = synchronized(lock) {
      destroyed = true
      val snapshot = pending.toList()
      pending.clear()
      snapshot
    }
    callbacks.forEach { it() }
  }
}
