package expo.modules.yeongduloudness

import android.content.Context
import android.media.AudioFormat
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.SystemClock
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.nio.ByteOrder
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger
import kotlin.math.abs

private object Meter {
  init {
    System.loadLibrary("yeongdu_meter")
  }

  external fun create(rate: Int, channels: Int): Long
  external fun push(handle: Long, samples: FloatArray, count: Int, channels: Int): Boolean
  external fun integrated(handle: Long): Double
  external fun peak(handle: Long): Double
  external fun destroy(handle: Long)
}

class YeongduLoudnessModule : Module() {
  private val cancelled = AtomicInteger()
  private val worker = Executors.newSingleThreadExecutor()

  override fun definition() = ModuleDefinition {
    Name("YeongduLoudness")

    Function("wifi") {
      val context = requireNotNull(appContext.reactContext)
      val manager = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
      val network = manager.getNetworkCapabilities(manager.activeNetwork)
      network?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true
    }

    Function("cancel") { id: Int -> cancelled.set(id) }
    OnDestroy {
      worker.shutdownNow()
    }
    AsyncFunction("measure") { uri: String, id: Int, promise: Promise ->
      worker.execute {
        android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_BACKGROUND)
        val result = runCatching {
          val context = requireNotNull(appContext.reactContext)
          val url = Uri.parse(uri)
          require(url.scheme == "file")
          val file = File(requireNotNull(url.path)).canonicalFile
          require(file.parentFile == File(context.filesDir, "local-music") ||
            file.parentFile == File(context.cacheDir, "mybox-playback"))
          measure(file, id)
        }
        promise.resolve(result.getOrNull())
      }
    }
  }

  private fun measure(file: File, id: Int): Map<String, Double> {
    val extractor = MediaExtractor()
    try {
      extractor.setDataSource(file.path)
      require(extractor.trackCount == 1)
      val format = extractor.getTrackFormat(0)
      val mime = requireNotNull(format.getString(MediaFormat.KEY_MIME))
      require(mime.startsWith("audio/"))
      extractor.selectTrack(0)
      val decoder = MediaCodec.createDecoderByType(mime)
      try {
        decoder.configure(format, null, null, 0)
        decoder.start()
        return decode(decoder, extractor, format, id)
      } finally {
        decoder.release()
      }
    } finally {
      extractor.release()
    }
  }

  private fun decode(codec: MediaCodec, extractor: MediaExtractor, format: MediaFormat, id: Int): Map<String, Double> {
    val rate = format.getInteger(MediaFormat.KEY_SAMPLE_RATE)
    val channels = format.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
    val duration = format.getLong(MediaFormat.KEY_DURATION) / 1e6
    require(duration in 0.4..3600.0)
    val deadline = SystemClock.elapsedRealtime() + 120000
    val info = MediaCodec.BufferInfo()
    val samples = FloatArray(8192)
    var frames = 0L
    var inputEnded = false
    var encoding = 0
    val meter = Meter.create(rate, channels)
    require(meter != 0L)
    try {
      while (true) {
        check(cancelled.get() < id && !Thread.currentThread().isInterrupted)
        check(SystemClock.elapsedRealtime() < deadline)
        if (!inputEnded) {
          val index = codec.dequeueInputBuffer(2000)
          if (index >= 0) {
            val input = requireNotNull(codec.getInputBuffer(index))
            val size = extractor.readSampleData(input, 0)
            if (size < 0) {
              inputEnded = true
              codec.queueInputBuffer(index, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
            } else {
              codec.queueInputBuffer(index, 0, size, extractor.sampleTime, 0)
              extractor.advance()
            }
          }
        }
        val index = codec.dequeueOutputBuffer(info, 2000)
        if (index == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
          val output = codec.outputFormat
          require(output.getInteger(MediaFormat.KEY_CHANNEL_COUNT) == channels)
          require(output.getInteger(MediaFormat.KEY_SAMPLE_RATE) == rate)
          encoding = if (output.containsKey(MediaFormat.KEY_PCM_ENCODING)) {
            output.getInteger(MediaFormat.KEY_PCM_ENCODING)
          } else {
            AudioFormat.ENCODING_PCM_16BIT
          }
          require(encoding == AudioFormat.ENCODING_PCM_16BIT || encoding == AudioFormat.ENCODING_PCM_FLOAT)
        }
        if (index < 0) {
          continue
        }
        if (info.size > 0) {
          require(encoding != 0)
          val pcm = requireNotNull(codec.getOutputBuffer(index)).order(ByteOrder.nativeOrder())
          val width = if (encoding == AudioFormat.ENCODING_PCM_FLOAT) 4 else 2
          require(pcm.remaining() == info.size && info.size % (channels * width) == 0)
          while (pcm.hasRemaining()) {
            val count = minOf(pcm.remaining() / width, samples.size)
            for (i in 0 until count) {
              samples[i] = if (width == 4) pcm.float else pcm.short / 32768f
            }
            require(Meter.push(meter, samples, count, channels))
            frames += count / channels
          }
        }
        codec.releaseOutputBuffer(index, false)
        if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) {
          break
        }
      }
      require(abs(frames.toDouble() / rate - duration) < 0.25)
      val lufs = Meter.integrated(meter)
      val peak = Meter.peak(meter)
      require(lufs.isFinite() && peak.isFinite())
      return mapOf("track" to lufs, "trackPeak" to peak)
    } finally {
      Meter.destroy(meter)
    }
  }
}
