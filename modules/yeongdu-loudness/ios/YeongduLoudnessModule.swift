import AVFoundation
import ExpoModulesCore
import Network

public class YeongduLoudnessModule: Module {
  private let worker = DispatchQueue(label: "music.loudness", qos: .utility)
  private let network = NWPathMonitor()
  private let lock = NSLock()
  private var cancelled = 0

  public func definition() -> ModuleDefinition {
    Name("YeongduLoudness")

    OnCreate {
      self.network.start(queue: DispatchQueue.global(qos: .utility))
    }
    OnDestroy {
      self.network.cancel()
      self.lock.withLock { self.cancelled = -1 }
    }

    Function("wifi") { () -> Bool in
      let path = self.network.currentPath
      return path.status == .satisfied && path.usesInterfaceType(.wifi)
    }

    Function("cancel") { (id: Int) in
      self.lock.withLock { self.cancelled = id }
    }
    AsyncFunction("measure") { (uri: String, id: Int) -> [String: Double]? in
      return try? self.measure(uri, id)
    }.runOnQueue(worker)
  }

  private func measure(_ uri: String, _ id: Int) throws -> [String: Double]? {
    guard let url = URL(string: uri), url.isFileURL else { return nil }
    let path = url.resolvingSymlinksInPath()
    let manager = FileManager.default
    let roots = [
      manager.urls(for: .documentDirectory, in: .userDomainMask).first?.appendingPathComponent("local-music"),
      manager.urls(for: .cachesDirectory, in: .userDomainMask).first?.appendingPathComponent("mybox-playback")
    ]
    guard roots.contains(where: { $0?.resolvingSymlinksInPath().path == path.deletingLastPathComponent().path })
    else { return nil }

    let file = try AVAudioFile(forReading: path, commonFormat: .pcmFormatFloat32, interleaved: false)
    let format = file.processingFormat
    let rate = format.sampleRate
    let length = file.length
    guard rate >= 32000, rate <= 192000, rate.rounded() == rate,
          (1...2).contains(format.channelCount), length > 0, Double(length) <= rate * 3600,
          let pcm = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 8192),
          let meter = yd_create(Int32(rate), Int32(format.channelCount)) else { return nil }
    defer { yd_destroy(meter) }

    let deadline = ProcessInfo.processInfo.systemUptime + 120
    var total: AVAudioFramePosition = 0
    while total < length {
      let stopped = lock.withLock { cancelled >= id || cancelled == -1 }
      guard !stopped, ProcessInfo.processInfo.systemUptime < deadline else { return nil }
      try file.read(into: pcm)
      guard pcm.frameLength > 0, let data = pcm.floatChannelData else { return nil }
      let lastChannel = Int(format.channelCount) - 1
      guard yd_push(meter, data[0], data[lastChannel], Int32(pcm.frameLength), 1) != 0 else { return nil }
      total += AVAudioFramePosition(pcm.frameLength)
    }
    let loudness = yd_integrated(meter)
    let peak = yd_true_peak(meter)
    guard loudness.isFinite, peak.isFinite else { return nil }
    return ["track": loudness, "trackPeak": peak]
  }
}
