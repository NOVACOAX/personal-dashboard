package app.hearth.dashboard.widgets

import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.SharedPreferences
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Shader
import android.os.SystemClock
import java.io.File
import android.view.View
import android.widget.RemoteViews
import es.antonborri.home_widget.HomeWidgetProvider
import app.hearth.dashboard.R

/**
 * The paper-book timer. Running: the book and a clock that ticks by itself (a Chronometer), Pause and Stop.
 * Paused: the clock stands, Resume and Stop. Stop opens the app, which asks for the page. Idle: the last book and
 * Start (or the app, when there's no last book).
 */
class TimerWidget : HomeWidgetProvider() {
    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray, widgetData: SharedPreferences) {
        val state = widgetData.getString("timer.state", "idle") ?: "idle"
        val book = widgetData.getString("timer.book", "") ?: ""
        val hasBook = widgetData.getBoolean("timer.hasBook", false)
        // Links that open the app name the timer they were made for, so a re-delivered old link can't stop a new one.
        val t = widgetData.getString("timer.startedAtMs", "0")
        val cover = loadCover(widgetData.getString("timer.cover", "") ?: "")
        for (id in appWidgetIds) {
            val views = RemoteViews(context.packageName, R.layout.widget_timer).apply {
                setTextViewText(R.id.timer_book, book.ifEmpty { "Book timer" })
                if (cover != null) setImageViewBitmap(R.id.timer_cover, cover)
                setViewVisibility(R.id.timer_cover, if (cover != null) View.VISIBLE else View.GONE)
                setOnClickPendingIntent(android.R.id.background, openApp(context, "homewidget://open/reading"))
                when (state) {
                    "running", "paused" -> {
                        val running = state == "running"
                        val elapsed = if (running) System.currentTimeMillis() - widgetData.millis("timer.startedAtMs") else widgetData.millis("timer.elapsedMs")
                        setChronometer(R.id.timer_clock, SystemClock.elapsedRealtime() - elapsed, null, running)
                        setViewVisibility(R.id.timer_clock, View.VISIBLE)
                        setViewVisibility(R.id.timer_note, if (running) View.GONE else View.VISIBLE)
                        setTextViewText(R.id.timer_note, "Paused")
                        setViewVisibility(R.id.timer_pause, View.VISIBLE)
                        setImageViewResource(R.id.timer_pause, if (running) R.drawable.ic_w_pause else R.drawable.ic_w_play)
                        setContentDescription(R.id.timer_pause, if (running) "Pause" else "Resume")
                        setOnClickPendingIntent(R.id.timer_pause, background(context, if (running) "homewidget://timer/pause" else "homewidget://timer/resume"))
                        setViewVisibility(R.id.timer_stop, View.VISIBLE)
                        setOnClickPendingIntent(R.id.timer_stop, openApp(context, "homewidget://timer/stop?t=$t"))
                        setViewVisibility(R.id.timer_action, View.GONE)
                    }
                    "needsPage" -> {
                        setViewVisibility(R.id.timer_clock, View.GONE)
                        setViewVisibility(R.id.timer_note, View.VISIBLE)
                        setTextViewText(R.id.timer_note, "Stopped · which page?")
                        setViewVisibility(R.id.timer_pause, View.GONE)
                        setViewVisibility(R.id.timer_stop, View.GONE)
                        setViewVisibility(R.id.timer_action, View.VISIBLE)
                        setTextViewText(R.id.timer_action, "Page")
                        setOnClickPendingIntent(R.id.timer_action, openApp(context, "homewidget://timer/page?t=$t"))
                    }
                    else -> {
                        setViewVisibility(R.id.timer_clock, View.GONE)
                        setViewVisibility(R.id.timer_note, View.VISIBLE)
                        setTextViewText(R.id.timer_note, if (hasBook) "Last read" else "Pick a book in the app")
                        setViewVisibility(R.id.timer_pause, View.GONE)
                        setViewVisibility(R.id.timer_stop, View.GONE)
                        setViewVisibility(R.id.timer_action, View.VISIBLE)
                        setTextViewText(R.id.timer_action, "Start")
                        setOnClickPendingIntent(R.id.timer_action, if (hasBook) background(context, "homewidget://timer/start") else openApp(context, "homewidget://open/reading"))
                    }
                }
            }
            appWidgetManager.updateAppWidget(id, views)
        }
    }

    /** The cover file the app keeps, small (a widget's bitmap must stay well under its memory limit) and rounded. */
    private fun loadCover(path: String): Bitmap? {
        if (path.isEmpty() || !File(path).exists()) return null
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(path, bounds)
        var sample = 1
        while (bounds.outWidth / (sample * 2) >= 120 && bounds.outHeight / (sample * 2) >= 180) sample *= 2
        val raw = BitmapFactory.decodeFile(path, BitmapFactory.Options().apply { inSampleSize = sample }) ?: return null
        val w = 120
        val h = 180
        val scale = maxOf(w.toFloat() / raw.width, h.toFloat() / raw.height)
        val out = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        val shader = BitmapShader(raw, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP).apply {
            setLocalMatrix(android.graphics.Matrix().apply {
                setScale(scale, scale)
                postTranslate((w - raw.width * scale) / 2f, (h - raw.height * scale) / 2f)
            })
        }
        Canvas(out).drawRoundRect(RectF(0f, 0f, w.toFloat(), h.toFloat()), 14f, 14f, Paint(Paint.ANTI_ALIAS_FLAG).apply { this.shader = shader })
        return out
    }
}
