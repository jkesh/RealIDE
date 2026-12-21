import AppKit
import WebKit

let runtime = Bundle.main.bundleURL.appendingPathComponent("Contents/Helpers/node")
if CommandLine.arguments.dropFirst().first == "--mcp" {
  let script = Bundle.main.resourceURL!.appendingPathComponent("mcp.mjs")
  let args: [UnsafeMutablePointer<CChar>?] = [strdup(runtime.path), strdup(script.path), nil]
  args.withUnsafeBufferPointer { _ = execv(runtime.path, $0.baseAddress!) }
  perror("RealIDE MCP")
  exit(1)
}

let clock = ProcessInfo.processInfo
let started = clock.systemUptime
let env = clock.environment
func trace(_ message: String) {
  if env["REALIDE_TRACE"] != nil {
    print(String(format: "%.1f ms  %@", (clock.systemUptime - started) * 1000, message))
    fflush(stdout)
  }
}

final class Preview: NSView {
  var text = ""
  var isFile = false
  override var isFlipped: Bool { true }
  override func draw(_ dirtyRect: NSRect) {
    NSColor.textBackgroundColor.setFill()
    bounds.fill()
    let font = NSFont.monospacedSystemFont(ofSize: 14, weight: .regular)
    (text as NSString).draw(
      in: bounds.insetBy(dx: 28, dy: 22),
      withAttributes: [
        .font: font, .foregroundColor: NSColor.textColor,
      ])
    trace(isFile ? "native text drawn" : "window drawn")
  }
}

final class Desktop: NSObject, NSApplicationDelegate, NSWindowDelegate, WKScriptMessageHandler,
  WKUIDelegate, WKNavigationDelegate
{
  let host = Process(), input = Pipe(), output = Pipe()
  let preview = Preview()
  var window: NSWindow!
  var web: WKWebView!
  var queue: [String] = []
  var base: URL?
  var lastPage: String?
  var expected: String?
  var seq = 0
  var dirty = false
  var quitting = false
  var startedHost = false
  var didShow = false
  var lastOpen = started
  var testStep = 0

  func application(_ application: NSApplication, open urls: [URL]) {
    for url in urls where url.isFileURL {
      NSDocumentController.shared.noteNewRecentDocumentURL(url)
      if startedHost { send(url.path) } else { queue.append(url.path) }
    }
    window?.makeKeyAndOrderFront(nil)
  }

  func applicationDidFinishLaunching(_ notification: Notification) {
    trace("app ready")
    let resources = Bundle.main.resourceURL!
    if let target = env["REALIDE_TEST_FILE"] { queue = [target] }
    let screen = NSScreen.main?.visibleFrame.size ?? NSSize(width: 1300, height: 840)
    window = NSWindow(
      contentRect: NSRect(
        x: 0, y: 0, width: min(1320, screen.width * 0.92), height: min(850, screen.height * 0.9)),
      styleMask: [.titled, .closable, .resizable, .miniaturizable], backing: .buffered, defer: false
    )
    window.title = "RealIDE"
    window.minSize = NSSize(width: 680, height: 420)
    window.center()
    window.setFrameAutosaveName("RealIDEWindow")
    window.delegate = self
    window.isReleasedWhenClosed = false
    let content = window.contentView!
    preview.frame = content.bounds
    preview.autoresizingMask = [.width, .height]
    content.addSubview(preview)
    let storage =
      env["REALIDE_TEST_HOME"].map { URL(fileURLWithPath: $0) }
      ?? FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".realide/desktop")
    do {
      let fm = FileManager.default
      try fm.createDirectory(
        at: storage, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
      let db = storage.appendingPathComponent("workspaces.json")
      let original = storage.deletingLastPathComponent().appendingPathComponent("workspaces.json")
      if env["REALIDE_TEST_HOME"] == nil && !fm.fileExists(atPath: db.path)
        && fm.fileExists(atPath: original.path)
      {
        try fm.copyItem(at: original, to: db)
      }
      var target = queue.last
      if target == nil, let data = try? Data(contentsOf: db),
        let first = (try? JSONSerialization.jsonObject(with: data) as? [[String: Any]])?.first,
        let root = first["root"] as? String, let active = first["active"] as? String
      {
        if !active.isEmpty && !active.hasPrefix("/") && !active.split(separator: "/").contains("..")
        {
          target = root + "/" + active
        } else if first["single"] == nil {
          target = root
        }
      }
      display(target)
      window.makeKeyAndOrderFront(nil)
      NSApp.activate(ignoringOtherApps: true)
      preview.display()
      trace("window submitted")
      installMenu()
      host.executableURL = runtime
      host.arguments = [resources.appendingPathComponent("host.mjs").path]
      let workspace = storage.appendingPathComponent("未命名项目", isDirectory: true)
      try fm.createDirectory(at: workspace, withIntermediateDirectories: true)
      host.currentDirectoryURL = workspace
      host.environment = [
        "REALIDE_HOME": storage.path, "REALIDE_DESKTOP": "1", "PORT": "0",
        "HOME": NSHomeDirectory(), "PATH": env["PATH"] ?? "/usr/bin:/bin",
      ]
      host.standardInput = input
      host.standardOutput = output
      host.terminationHandler = { _ in
        DispatchQueue.main.async {
          if !self.quitting { self.fail("本地服务已退出。请重新启动 RealIDE。") }
        }
      }
      try host.run()
      startedHost = true
      if queue.isEmpty { queue = [""] }
      for path in queue { send(path, initial: true) }
      queue = []
      Task { @MainActor in
        do {
          for try await line in output.fileHandleForReading.bytes.lines {
            if let data = try JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: Any]
            {
              received(data)
            }
          }
        } catch { fail(error.localizedDescription) }
      }
      DispatchQueue.main.async { self.setupWeb() }
    } catch { fail(error.localizedDescription) }
  }

  func display(_ target: String?) {
    trace("preview requested")
    let title = target.map { URL(fileURLWithPath: $0).lastPathComponent } ?? "RealIDE"
    window.title = title
    preview.text = title
    preview.isFile = false
    if let file = target {
      let fd = Darwin.open(file, O_RDONLY | O_NONBLOCK | O_CLOEXEC)
      if fd >= 0 {
        defer { close(fd) }
        var meta = stat()
        if fstat(fd, &meta) == 0 && meta.st_mode & S_IFMT == S_IFDIR {
          if let directory = opendir(file) {
            defer { closedir(directory) }
            var names = [String]()
            for _ in 0..<36 {
              guard let entry = readdir(directory) else { break }
              let name = withUnsafePointer(to: &entry.pointee.d_name) {
                $0.withMemoryRebound(to: CChar.self, capacity: 1024) { String(cString: $0) }
              }
              if !name.hasPrefix(".") { names.append(name) }
            }
            preview.text += "\n\n" + names.sorted().joined(separator: "\n")
          }
        } else if meta.st_mode & S_IFMT == S_IFREG {
          var buf = [UInt8](repeating: 0, count: 8192)
          let n = read(fd, &buf, buf.count)
          if n > 0 && !buf.prefix(n).contains(0) {
            preview.text = String(decoding: buf.prefix(n), as: UTF8.self)
            preview.isFile = true
          }
        }
      }
    }
    preview.isHidden = false
    preview.needsDisplay = true
  }

  func send(_ target: String, initial: Bool = false) {
    lastOpen = clock.systemUptime
    seq += 1
    expected = nil
    if !initial && !dirty {
      display(target)
      preview.display()
    }
    do {
      var data = try JSONSerialization.data(withJSONObject: ["target": target, "seq": seq])
      data.append(10)
      try input.fileHandleForWriting.write(contentsOf: data)
    } catch { fail(error.localizedDescription) }
  }

  func setupWeb() {
    let config = WKWebViewConfiguration()
    config.websiteDataStore = .nonPersistent()
    config.userContentController.add(self, name: "workbench")
    web = WKWebView(frame: window.contentView!.bounds, configuration: config)
    web.autoresizingMask = [.width, .height]
    web.uiDelegate = self
    web.navigationDelegate = self
    window.contentView!.addSubview(web, positioned: .below, relativeTo: preview)
    if let base { web.load(URLRequest(url: base)) }
  }

  func received(_ data: [String: Any]) {
    trace("Cordis ready")
    if let url = data["url"] as? String, let address = URL(string: url), address.host == "127.0.0.1"
    {
      base = address
      web?.load(URLRequest(url: address))
    }
    if (data["seq"] as? Int) != seq { return }
    expected = data["file"] as? String
    if let message = data["error"] as? String {
      let alert = NSAlert()
      alert.messageText = message
      alert.beginSheetModal(for: window)
    }
    reveal()
  }

  func reveal() {
    guard let expected, expected == lastPage else { return }
    preview.isHidden = true
    didShow = true
    trace("workbench ready after \(Int((clock.systemUptime-lastOpen)*1000)) ms")
    window.makeFirstResponder(web)
    if !expected.isEmpty { command("focus") }
    self.expected = nil
    if env["REALIDE_TEST_HOME"] != nil && env["REALIDE_AUTOQUIT"] != nil {
      if testStep == 0, let second = env["REALIDE_TEST_SECOND"] {
        testStep = 1
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { self.send(second) }
      } else {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { NSApp.terminate(nil) }
      }
    }
  }

  func userContentController(
    _ controller: WKUserContentController, didReceive message: WKScriptMessage
  ) {
    guard message.frameInfo.isMainFrame, let data = message.body as? [String: Any] else { return }
    if let value = data["dirty"] as? Bool {
      dirty = value
      window.isDocumentEdited = value
    }
    if data["picker"] != nil { choose(true) }
    if let error = data["error"] { trace("JS error \(error)") }
    if let file = data["file"] as? String {
      trace("web editor \(data["editable"] ?? false)")
      lastPage = file
      window.title =
        file.isEmpty ? "RealIDE" : URL(fileURLWithPath: file).lastPathComponent + " — RealIDE"
      reveal()
    }
  }

  func webView(
    _ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
    decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
  ) {
    guard let dest = action.request.url, let base, dest.host == base.host, dest.port == base.port,
      dest.scheme == base.scheme, dest.path == "/" || dest.path.isEmpty
    else {
      decisionHandler(.cancel)
      return
    }
    decisionHandler(.allow)
  }
  func webView(
    _ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
    initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void
  ) {
    let alert = NSAlert()
    alert.messageText = message
    alert.addButton(withTitle: "取消")
    alert.addButton(withTitle: "放弃")
    alert.beginSheetModal(for: window) { completionHandler($0 == .alertSecondButtonReturn) }
  }
  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    if dirty { fail("编辑器进程意外退出。未保存内容可能已丢失。") }
    dirty = false
    window.isDocumentEdited = false
    webView.reload()
  }
  func webView(
    _ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!,
    withError error: Error
  ) { fail(error.localizedDescription) }
  func fail(_ message: String) {
    trace(message)
    if didShow {
      let a = NSAlert()
      a.messageText = message
      a.beginSheetModal(for: window)
    } else {
      preview.text = message
      preview.needsDisplay = true
    }
  }
  func command(_ name: String) { web?.evaluateJavaScript("window.realIDECommand?.('\(name)')") }
  @objc func action(_ sender: NSMenuItem) {
    if sender.representedObject as? String == "open" {
      choose(false)
    } else {
      command(sender.representedObject as! String)
    }
  }
  func choose(_ folder: Bool) {
    let panel = NSOpenPanel()
    panel.canChooseDirectories = true
    panel.canChooseFiles = !folder
    panel.beginSheetModal(for: window) { result in
      guard result == .OK, let url = panel.url else { return }
      if folder {
        self.web.callAsyncJavaScript(
          "document.getElementById('folderPath').value=path", arguments: ["path": url.path],
          in: nil, in: .page, completionHandler: nil)
      } else {
        self.application(NSApp, open: [url])
      }
    }
  }
  @objc func copyMCP() {
    let server: [String: Any] = ["command": Bundle.main.executableURL!.path, "args": ["--mcp"]]
    guard
      let data = try? JSONSerialization.data(
        withJSONObject: ["mcpServers": ["realide": server]],
        options: [.prettyPrinted, .withoutEscapingSlashes]),
      let config = String(data: data, encoding: .utf8)
    else { return }
    NSPasteboard.general.clearContents()
    NSPasteboard.general.setString(config, forType: .string)
  }

  @objc func licenses(_ item: NSMenuItem) {
    if let name = item.representedObject as? String,
      let file = Bundle.main.url(forResource: name, withExtension: "txt")
    {
      NSWorkspace.shared.open(file)
    }
  }

  func installMenu() {
    let bar = NSMenu()
    func menu(_ title: String) -> NSMenu {
      let item = bar.addItem(withTitle: title, action: nil, keyEquivalent: "")
      let m = NSMenu(title: title)
      item.submenu = m
      return m
    }
    let app = menu("RealIDE")
    app.addItem(
      withTitle: "关于 RealIDE", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)),
      keyEquivalent: "")
    app.addItem(withTitle: "复制 MCP 配置", action: #selector(copyMCP), keyEquivalent: "").target = self
    app.addItem(.separator())
    app.addItem(
      withTitle: "隐藏 RealIDE", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
    app.addItem(
      withTitle: "退出 RealIDE", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
    let file = menu("文件")
    for (title, key, name) in [
      ("新建文件…", "n", "create"), ("新建项目…", "N", "newProject"),
      ("打开文件或目录…", "o", "open"), ("打开项目…", "O", "folder"),
      ("保存", "s", "save"), ("快速打开…", "p", "quick"),
    ] {
      let item = file.addItem(withTitle: title, action: #selector(action(_:)), keyEquivalent: key)
      item.target = self
      item.representedObject = name
    }
    file.addItem(
      withTitle: "关闭窗口", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
    let edit = menu("编辑")
    for (title, key, selector) in [
      ("撤销", "z", "undo:"), ("重做", "Z", "redo:"), ("剪切", "x", "cut:"), ("拷贝", "c", "copy:"),
      ("粘贴", "v", "paste:"), ("全选", "a", "selectAll:"),
    ] {
      edit.addItem(withTitle: title, action: NSSelectorFromString(selector), keyEquivalent: key)
    }
    let view = menu("视图")
    let side = view.addItem(withTitle: "切换侧栏", action: #selector(action(_:)), keyEquivalent: "b")
    side.target = self
    side.representedObject = "left"
    view.addItem(
      withTitle: "全屏", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f"
    ).keyEquivalentModifierMask = [.control, .command]
    let help = menu("帮助")
    for (title, name) in [("RealIDE 许可", "LICENSE"), ("第三方许可", "ThirdPartyNotices")] {
      let item = help.addItem(withTitle: title, action: #selector(licenses(_:)), keyEquivalent: "")
      item.target = self
      item.representedObject = name
    }
    NSApp.mainMenu = bar
  }
  func windowShouldClose(_ sender: NSWindow) -> Bool {
    NSApp.terminate(nil)
    return false
  }
  func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
    if dirty {
      let alert = NSAlert()
      alert.messageText = "仍有未保存的更改。"
      alert.addButton(withTitle: "返回编辑")
      alert.addButton(withTitle: "放弃更改并退出")
      if alert.runModal() != .alertSecondButtonReturn { return .terminateCancel }
    }
    quitting = true
    try? input.fileHandleForWriting.close()
    return .terminateNow
  }
}
let app = NSApplication.shared
let delegate = Desktop()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
