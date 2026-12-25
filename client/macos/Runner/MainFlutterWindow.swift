import Cocoa
import FlutterMacOS

class MainFlutterWindow: NSWindow, NSWindowDelegate {
  private static let desktopTitleBarHeight: CGFloat = 42.0
  private var windowChannel: FlutterMethodChannel?
  private var trafficLightObservers: [NSObjectProtocol] = []
  private var observedTrafficLightObjectIds = Set<ObjectIdentifier>()
  private var isPositioningTrafficLights = false

  override func awakeFromNib() {
    let flutterViewController = FlutterViewController()
    let initialSize = NSSize(width: 1360, height: 860)
    self.contentViewController = flutterViewController
    self.setContentSize(initialSize)
    self.minSize = NSSize(width: 900, height: 600)
    self.title = "Yggdrasill"

    // 一体式无黑条透明标题栏：保留原生交通灯与全屏行为，由 Flutter 顶栏空白区接管拖拽与双击缩放。
    self.styleMask.insert(.fullSizeContentView)
    self.titlebarAppearsTransparent = true
    self.titleVisibility = .hidden
    self.isMovableByWindowBackground = false
    self.collectionBehavior.insert(.fullScreenPrimary)
    let autosaveName = "YggdrasillMainWindow"
    let restoredFrame = self.setFrameUsingName(autosaveName)
    self.setFrameAutosaveName(autosaveName)
    if !restoredFrame {
      self.center()
    }
    self.delegate = self

    RegisterGeneratedPlugins(registry: flutterViewController)

    let channel = FlutterMethodChannel(
      name: "yggdrasill/window",
      binaryMessenger: flutterViewController.engine.binaryMessenger
    )
    channel.setMethodCallHandler { [weak self] call, result in
      guard let window = self else {
        result(nil)
        return
      }
      switch call.method {
      case "startDragging":
        if let event = NSApp.currentEvent,
          event.type == .leftMouseDown || event.type == .leftMouseDragged
        {
          window.performDrag(with: event)
        }
        result(nil)
      case "toggleMaximize":
        window.performZoom(nil)
        result(nil)
      default:
        result(FlutterMethodNotImplemented)
      }
    }
    self.windowChannel = channel

    super.awakeFromNib()

    installTrafficLightObservers()
    positionTrafficLights()
    DispatchQueue.main.async { [weak self] in
      self?.positionTrafficLights()
    }
  }

  deinit {
    let center = NotificationCenter.default
    for token in trafficLightObservers {
      center.removeObserver(token)
    }
  }

  override func layoutIfNeeded() {
    super.layoutIfNeeded()
    positionTrafficLights()
  }

  override func orderFront(_ sender: Any?) {
    super.orderFront(sender)
    positionTrafficLights()
  }

  override func makeKeyAndOrderFront(_ sender: Any?) {
    super.makeKeyAndOrderFront(sender)
    positionTrafficLights()
  }

  func windowDidResize(_ notification: Notification) {
    positionTrafficLights()
  }

  func windowDidEndLiveResize(_ notification: Notification) {
    positionTrafficLights()
  }

  func windowDidBecomeKey(_ notification: Notification) {
    positionTrafficLights()
  }

  func windowDidResignKey(_ notification: Notification) {
    positionTrafficLights()
  }

  func windowDidExitFullScreen(_ notification: Notification) {
    ensureTrafficLightObserversCurrent()
    positionTrafficLights()
  }

  func windowDidChangeScreen(_ notification: Notification) {
    ensureTrafficLightObserversCurrent()
    positionTrafficLights()
  }

  private func currentTrafficLightObjectIds() -> Set<ObjectIdentifier> {
    let buttonTypes: [NSWindow.ButtonType] = [.closeButton, .miniaturizeButton, .zoomButton]
    var ids = Set<ObjectIdentifier>()
    for type in buttonTypes {
      guard let button = standardWindowButton(type) else { continue }
      ids.insert(ObjectIdentifier(button))
      if let superview = button.superview {
        ids.insert(ObjectIdentifier(superview))
      }
    }
    return ids
  }

  private func ensureTrafficLightObserversCurrent() {
    if currentTrafficLightObjectIds() != observedTrafficLightObjectIds {
      installTrafficLightObservers()
    }
  }

  private func installTrafficLightObservers() {
    let center = NotificationCenter.default
    for token in trafficLightObservers {
      center.removeObserver(token)
    }
    trafficLightObservers.removeAll()
    observedTrafficLightObjectIds.removeAll()

    let buttonTypes: [NSWindow.ButtonType] = [.closeButton, .miniaturizeButton, .zoomButton]

    for type in buttonTypes {
      guard let button = standardWindowButton(type) else { continue }
      button.postsFrameChangedNotifications = true
      let buttonId = ObjectIdentifier(button)
      if observedTrafficLightObjectIds.insert(buttonId).inserted {
        trafficLightObservers.append(
          center.addObserver(
            forName: NSView.frameDidChangeNotification,
            object: button,
            queue: nil
          ) { [weak self] _ in
            guard let self = self else { return }
            if Thread.isMainThread {
              self.positionTrafficLights()
            } else {
              DispatchQueue.main.async { [weak self] in
                self?.positionTrafficLights()
              }
            }
          }
        )
      }
      if let superview = button.superview {
        superview.postsFrameChangedNotifications = true
        let superId = ObjectIdentifier(superview)
        if observedTrafficLightObjectIds.insert(superId).inserted {
          trafficLightObservers.append(
            center.addObserver(
              forName: NSView.frameDidChangeNotification,
              object: superview,
              queue: nil
            ) { [weak self] _ in
              guard let self = self else { return }
              if Thread.isMainThread {
                self.positionTrafficLights()
              } else {
                DispatchQueue.main.async { [weak self] in
                  self?.positionTrafficLights()
                }
              }
            }
          )
        }
      }
    }
  }

  /// 将原生三枚红绿灯的垂直中线稳定对齐于 42 pt 高的 DesktopTitleBar 中线（窗口顶向下 21 pt），
  /// 保持原生水平间距与左边距位于左侧 78 px 安全区内，不引入额外系统顶条或底线。
  private func positionTrafficLights() {
    guard !isPositioningTrafficLights else { return }
    guard !styleMask.contains(.fullScreen) else { return }

    let buttonTypes: [NSWindow.ButtonType] = [.closeButton, .miniaturizeButton, .zoomButton]
    let buttons = buttonTypes.compactMap { standardWindowButton($0) }
    guard buttons.count == 3, let superview = buttons[0].superview else { return }

    let targetCenterYInWindow = frame.height - (Self.desktopTitleBarHeight * 0.5)
    let targetCenterYInSuperview = superview.convert(
      NSPoint(x: 0, y: targetCenterYInWindow),
      from: nil
    ).y

    isPositioningTrafficLights = true
    defer { isPositioningTrafficLights = false }

    superview.clipsToBounds = false
    superview.superview?.clipsToBounds = false

    for button in buttons {
      let targetOriginY = round(targetCenterYInSuperview - (button.frame.height * 0.5))
      if abs(button.frame.origin.y - targetOriginY) > 0.25 {
        button.setFrameOrigin(NSPoint(x: button.frame.origin.x, y: targetOriginY))
      }
    }
  }
}
