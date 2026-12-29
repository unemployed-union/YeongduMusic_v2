import AVFoundation
import ExpoModulesCore
import Network

public class YeongduLoudnessModule: Module {
  private let worker = DispatchQueue(label: "music.loudness", qos: .utility)
  private let network = NWPathMonitor()
  private let lock = NSLock()
  private var cancelled = 0
  private var destroyed = false

  public func definition() -> ModuleDefinition {
    Name("YeongduLoudness")

    OnCreate {
      self.network.start(queue: DispatchQueue.global(qos: .utility))
    }
    OnDestroy {
      self.network.cancel()
      self.lock.withLock { self.destroyed = true }
    }

    Function("wifi") { () -> Bool in
      let path = self.network.currentPath
      return path.status == .satisfied && path.usesInterfaceType(.wifi)
    }

    Function("cancel") { (id: Int) in
      self.lock.withLock {
        if id > self.cancelled {
          self.cancelled = id
        }
      }
    }
    AsyncFunction("measure") { (uri: String, id: Int) -> [String: Double]? in
      return try? self.measure(uri, id)
    }.runOnQueue(worker)
  }

  private func isCancelled(_ id: Int) -> Bool {
    lock.withLock { self.destroyed || id <= 0 || self.cancelled >= id }
  }

  private func measure(_ uri: String, _ id: Int) throws -> [String: Double]? {
    guard !isCancelled(id) else { return nil }
    guard let url = URL(string: uri),
          url.isFileURL,
          url.query == nil,
          url.fragment == nil else { return nil }
    let path = url.standardizedFileURL.resolvingSymlinksInPath()
    let manager = FileManager.default
    var isDirectory: ObjCBool = false
    guard manager.fileExists(atPath: path.path, isDirectory: &isDirectory),
          !isDirectory.boolValue else { return nil }
    let roots = [
      manager.urls(for: .documentDirectory, in: .userDomainMask).first?.appendingPathComponent("local-music"),
      manager.urls(for: .cachesDirectory, in: .userDomainMask).first?.appendingPathComponent("mybox-playback")
    ]
    let parentPath = path.deletingLastPathComponent().path
    guard roots.contains(where: { $0?.standardizedFileURL.resolvingSymlinksInPath().path == parentPath })
    else { return nil }

    let file = try AVAudioFile(forReading: path, commonFormat: .pcmFormatFloat32, interleaved: false)
    let format = file.processingFormat
    let rate = format.sampleRate
    guard rate >= 32000, rate <= 192000, rate.rounded() == rate,
          (Int(rate) % 10) == 0,
          (1...2).contains(format.channelCount),
          let pcm = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 8192),
          let meter = yd_create(Int32(rate), Int32(format.channelCount)) else { return nil }
    defer { yd_destroy(meter) }

    let estimatedLength = file.length
    let maxFrames = AVAudioFramePosition(rate * 3600)
    let deadline = ProcessInfo.processInfo.systemUptime + 120
    var total: AVAudioFramePosition = 0
    while true {
      guard !isCancelled(id), ProcessInfo.processInfo.systemUptime < deadline else { return nil }
      if estimatedLength > 0 && file.framePosition >= estimatedLength {
        break
      }
      pcm.frameLength = 0
      try file.read(into: pcm)
      if pcm.frameLength == 0 {
        break
      }
      guard let data = pcm.floatChannelData else { return nil }
      let rightChannel: UnsafePointer<Float>? = format.channelCount == 2 ? UnsafePointer(data[1]) : nil
      guard yd_push(meter, data[0], rightChannel, Int32(pcm.frameLength), 1) != 0 else { return nil }
      total += AVAudioFramePosition(pcm.frameLength)
      guard total <= maxFrames else { return nil }
    }
    let decodedDuration = Double(total) / rate
    guard decodedDuration >= 0.4, decodedDuration <= 3600.0 else { return nil }
    let loudness = yd_integrated(meter)
    let peak = yd_true_peak(meter)
    guard loudness.isFinite, peak.isFinite else { return nil }
    return ["track": loudness, "trackPeak": peak]
  }
}
