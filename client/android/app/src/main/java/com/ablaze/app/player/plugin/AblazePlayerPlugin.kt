package com.ablaze.app.player.plugin

import android.content.Intent
import com.ablaze.app.player.ui.PlayerActivity
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import android.util.Log

@CapacitorPlugin(name = "AblazePlayer")
class AblazePlayerPlugin : Plugin() {

    companion object {
        @Volatile
        private var pendingCall: PluginCall? = null

        /** PlayerActivity 结束后回调 JS，让网页端决定是否需要回退。 */
        fun onPlayerFinished(fallbackToWeb: Boolean, reason: String?) {
            val call = pendingCall
            pendingCall = null
            if (call == null) return
            val result = JSObject().put("fallbackToWeb", fallbackToWeb)
            if (!reason.isNullOrBlank()) result.put("reason", reason)
            call.resolve(result)
        }
    }

    @PluginMethod
    fun play(call: PluginCall) {
        val title = call.getString("title") ?: ""
        val cover = call.getString("cover") ?: ""
        val token = call.getString("token") ?: ""
        val episode = call.getInt("episode", 1)
        val animeId = call.getString("animeId") ?: ""
        val playlistId = call.getString("playlistId") ?: "1"
        val serverBase = call.getString("serverBase") ?: ""
        val sourceId = call.getString("sourceId") ?: "acgkkkk"
        val detailJson = call.getString("detailJson") ?: ""
        val resumePositionMs = runCatching { (call.getDouble("resumePositionMs", 0.0) ?: 0.0).toLong() }.getOrDefault(0L)
        Log.i("Ablaze", "plugin play resumePositionMs=" + resumePositionMs)

        // 优先使用网页端解析出的 HTTP 直链；旧 token 模式继续兼容
        val streamUrl = call.getString("streamUrl") ?: ""
        val resolvedStream = when {
            streamUrl.startsWith("http") -> streamUrl
            serverBase.isNotEmpty() && token.isNotEmpty() -> "${serverBase}/api/play/stream/$token"
            else -> ""
        }

        pendingCall?.let { old -> old.reject("已有新的播放请求，旧请求已取消") }
        pendingCall = call

        val intent = Intent(activity, PlayerActivity::class.java).apply {
            putExtra("title", title)
            putExtra("cover", cover)
            putExtra("token", token)
            putExtra("streamUrl", resolvedStream)
            putExtra("episode", episode)
            putExtra("animeId", animeId)
            putExtra("playlistId", playlistId)
            putExtra("serverBase", serverBase)
            putExtra("sourceId", sourceId)
            putExtra("detailJson", detailJson)
            putExtra("resumePositionMs", resumePositionMs)
        }

        try {
            activity.startActivity(intent)
        } catch (e: Exception) {
            pendingCall = null
            call.reject("无法启动播放器: ${e.message}")
        }
    }

    @PluginMethod
    fun pause(call: PluginCall) {
        call.resolve()
    }

    @PluginMethod
    fun seek(call: PluginCall) {
        call.resolve()
    }

    @PluginMethod
    fun setSpeed(call: PluginCall) {
        call.resolve()
    }
}
