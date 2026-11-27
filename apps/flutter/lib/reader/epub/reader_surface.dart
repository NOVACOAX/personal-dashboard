import 'dart:async';

import 'package:flutter/material.dart';
import 'package:webview_flutter/webview_flutter.dart';

/// Where the book is drawn: a WebView running assets/reader/reader.js (tests use a fake).
abstract class ReaderSurface {
  /// reader.js's messages (JSON), from its `HearthBridge` channel.
  Stream<String> get messages;
  Future<void> run(String js);

  /// The page colour, set before the first paint so nothing flashes white.
  Future<void> setBackground(Color c);
  Widget build(BuildContext context);
  void dispose();
}

class WebViewSurface implements ReaderSurface {
  WebViewSurface({required Color background}) {
    _controller = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..addJavaScriptChannel('HearthBridge', onMessageReceived: (m) => _messages.add(m.message))
      ..setNavigationDelegate(NavigationDelegate(
        // The book never leaves the reader: a link out of it does nothing (Kavita's in-book links are handled in JS).
        onNavigationRequest: (r) => r.url.startsWith('file:') || r.url.startsWith('about:') || r.url.startsWith('data:') ? NavigationDecision.navigate : NavigationDecision.prevent,
      ));
    unawaited(setBackground(background));
    unawaited(_controller.loadFlutterAsset('assets/reader/reader.html'));
  }

  late final WebViewController _controller;
  final _messages = StreamController<String>.broadcast();

  @override
  Stream<String> get messages => _messages.stream;

  @override
  Future<void> run(String js) => _controller.runJavaScript(js);

  @override
  Future<void> setBackground(Color c) async {
    try {
      await _controller.setBackgroundColor(c);
    } on Object {
      // Not every platform's WebView can (the page's own background covers it).
    }
  }

  @override
  Widget build(BuildContext context) => WebViewWidget(controller: _controller);

  @override
  void dispose() => unawaited(_messages.close());
}
