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
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.atomic.AtomicBoolean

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
  private val loudnessJobRegistry = LoudnessJobRegistry()
  private val worker = Executors.newSingleThreadExecutor()

  override fun definition() = ModuleDefinition {
    Name("YeongduLoudness")

    Function("wifi") {
      val context = requireNotNull(appContext.reactContext)
      val manager = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
      val network = manager.getNetworkCapabilities(manager.activeNetwork)
      network?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true
    }

    Function("cancel") { id: Int -> loudnessJobRegistry.cancel(id) }

    OnDestroy {
      loudnessJobRegistry.destroy()
      worker.shutdownNow()
    }

    AsyncFunction("measure") { uri: String, id: Int, promise: Promise ->
      val settled = AtomicBoolean(false)
      val finish = { value: Map<String, Double>? ->
        if (settled.compareAndSet(false, true)) {
          promise.resolve(value)
        }
      }
      val onDestroy = { finish(null) }
      if (loudnessJobRegistry.isCancelled(id) || !loudnessJobRegistry.register(onDestroy)) {
        finish(null)
        return@AsyncFunction
      }
      try {
        worker.execute {
          android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_BACKGROUND)
          try {
            if (loudnessJobRegistry.isCancelled(id)) {
              finish(null)
              return@execute
            }
            val result = runCatching {
              val context = requireNotNull(appContext.reactContext)
              val url = Uri.parse(uri)
              require(
                url.scheme == "file" &&
                  url.authority.isNullOrEmpty() &&
                  url.query == null &&
                  url.fragment == null,
              )
              val file = File(requireNotNull(url.path))
              val roots = listOf(
                File(context.filesDir, "local-music"),
                File(context.cacheDir, "mybox-playback"),
              )
              require(isAllowedLoudnessFile(file, roots))
              measure(file.canonicalFile, id)
            }
            finish(result.getOrNull())
          } finally {
            loudnessJobRegistry.unregister(onDestroy)
          }
        }
      } catch (_: RejectedExecutionException) {
        loudnessJobRegistry.unregister(onDestroy)
        finish(null)
      }
    }
  }

  private fun measure(file: File, id: Int): Map<String, Double> {
    val extractor = MediaExtractor()
    try {
      extractor.setDataSource(file.path)
      val tracks = (0 until extractor.trackCount).map { index ->
        val trackFormat = extractor.getTrackFormat(index)
        val mime = trackFormat.getString(MediaFormat.KEY_MIME)
        val isDefault = trackFormat.containsKey(MediaFormat.KEY_IS_DEFAULT) &&
          trackFormat.getInteger(MediaFormat.KEY_IS_DEFAULT) != 0
        TrackDescriptor(index = index, mime = mime, isDefault = isDefault)
      }
      val selectedIndex = selectAudioTrack(tracks)
      require(selectedIndex >= 0)
      val format = extractor.getTrackFormat(selectedIndex)
      val mime = requireNotNull(format.getString(MediaFormat.KEY_MIME))
      extractor.selectTrack(selectedIndex)
      val decoder = MediaCodec.createDecoderByType(mime)
      try {
        decoder.configure(format, null, null, 0)
        decoder.start()
        return decode(decoder, extractor, format, mime, id)
      } finally {
        runCatching { decoder.stop() }
        decoder.release()
      }
    } finally {
      extractor.release()
    }
  }

  private fun readOutputFormat(format: MediaFormat): Triple<Int, Int, Int> {
    val rate = format.getInteger(MediaFormat.KEY_SAMPLE_RATE)
    val channels = format.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
    val encoding = if (format.containsKey(MediaFormat.KEY_PCM_ENCODING)) {
      format.getInteger(MediaFormat.KEY_PCM_ENCODING)
    } else {
      AudioFormat.ENCODING_PCM_16BIT
    }
    require(rate in 32000..192000 && rate % 10 == 0)
    require(channels in 1..2)
    require(encoding == AudioFormat.ENCODING_PCM_16BIT || encoding == AudioFormat.ENCODING_PCM_FLOAT)
    return Triple(rate, channels, encoding)
  }

  private fun decode(
    codec: MediaCodec,
    extractor: MediaExtractor,
    inputFormat: MediaFormat,
    mime: String,
    id: Int,
  ): Map<String, Double> {
    val declaredDuration = if (inputFormat.containsKey(MediaFormat.KEY_DURATION)) {
      inputFormat.getLong(MediaFormat.KEY_DURATION) / 1e6
    } else {
      null
    }
    if (mime != "audio/mpeg" && declaredDuration != null) {
      require(declaredDuration.isFinite() && declaredDuration <= 3900.0)
    }
    val deadline = SystemClock.elapsedRealtime() + 120000
    val info = MediaCodec.BufferInfo()
    val samples = FloatArray(8192)
    var frames = 0L
    var inputEnded = false
    var rate = 0
    var channels = 0
    var encoding = 0
    var meter = 0L

    fun configureMeter(outputFormat: MediaFormat) {
      val (outRate, outChannels, outEncoding) = readOutputFormat(outputFormat)
      if (meter == 0L) {
        rate = outRate
        channels = outChannels
        encoding = outEncoding
        meter = Meter.create(rate, channels)
        require(meter != 0L)
      } else {
        require(outRate == rate && outChannels == channels)
        encoding = outEncoding
      }
    }

    try {
      while (true) {
        check(!loudnessJobRegistry.isCancelled(id) && !Thread.currentThread().isInterrupted)
        check(SystemClock.elapsedRealtime() < deadline)
        if (!inputEnded) {
          val inputIndex = codec.dequeueInputBuffer(2000)
          if (inputIndex >= 0) {
            val input = requireNotNull(codec.getInputBuffer(inputIndex))
            val size = extractor.readSampleData(input, 0)
            if (size < 0) {
              inputEnded = true
              codec.queueInputBuffer(inputIndex, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
            } else {
              codec.queueInputBuffer(inputIndex, 0, size, extractor.sampleTime, 0)
              extractor.advance()
            }
          }
        }
        val outputIndex = codec.dequeueOutputBuffer(info, 2000)
        if (outputIndex == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
          configureMeter(codec.outputFormat)
          continue
        }
        if (outputIndex < 0) {
          continue
        }
        try {
          if (info.size > 0) {
            if (meter == 0L) {
              configureMeter(codec.outputFormat)
            }
            val pcm = requireNotNull(codec.getOutputBuffer(outputIndex))
            frames += extractPcmSamples(
              buffer = pcm,
              offset = info.offset,
              size = info.size,
              encoding = encoding,
              channels = channels,
              dst = samples,
            ) { count ->
              Meter.push(meter, samples, count, channels)
            }
            check(frames.toDouble() / rate <= 3600.0)
          }
        } finally {
          codec.releaseOutputBuffer(outputIndex, false)
        }
        if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) {
          break
        }
      }
      require(meter != 0L && rate > 0)
      val decodedDuration = frames.toDouble() / rate
      require(validateDecodedDuration(mime, decodedDuration, declaredDuration, inputEnded))
      val lufs = Meter.integrated(meter)
      val peak = Meter.peak(meter)
      require(lufs.isFinite() && peak.isFinite())
      return mapOf("track" to lufs, "trackPeak" to peak)
    } finally {
      if (meter != 0L) {
        Meter.destroy(meter)
      }
    }
  }
}
