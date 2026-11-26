import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:personal_dashboard/reader/epub/reader_surface.dart';

/// The WebView, faked: records every Hearth.* call and lets a test send reader.js's messages.
class FakeReaderSurface implements ReaderSurface {
  final calls = <String>[];
  final _messages = StreamController<String>.broadcast();

  @override
  Stream<String> get messages => _messages.stream;

  @override
  Future<void> run(String js) async => calls.add(js);

  @override
  Future<void> setBackground(Color c) async {}

  void emit(Map<String, dynamic> m) => _messages.add(jsonEncode(m));

  /// The calls of one Hearth function.
  List<String> of(String fn) => calls.where((c) => c.startsWith('Hearth.$fn(')).toList();

  @override
  Widget build(BuildContext context) => const ColoredBox(color: Color(0xfffbfaf6), child: SizedBox.expand());

  @override
  void dispose() => unawaited(_messages.close());
}
