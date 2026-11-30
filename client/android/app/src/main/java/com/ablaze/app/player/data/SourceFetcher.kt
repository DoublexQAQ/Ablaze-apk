package com.ablaze.app.player.data

import android.net.Uri
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL

/**
 * 源站抓取：原生播放器内部解析详情/选集/播放直链，和 Web 端爬虫保持同源逻辑。
 */
object SourceFetcher {

    data class EpisodeData(val index: Int, val title: String)
    data class PlaylistData(val id: String, val name: String, val episodes: List<EpisodeData>)
    data class DetailData(val title: String, val cover: String, val playlists: List<PlaylistData>)

    private val sources = linkedMapOf(
        "acgkkkk" to "https://www.acgkkkk.com",
        "kdyy8" to "https://www.kdyy8.com",
        "4kvms" to "https://www.4kvms.org",
        "699dm" to "https://www.699dm.com",
        "233dm" to "https://cn.233dm.com",
        "age985" to "https://www.age985.com"
    )

    fun baseUrl(sourceId: String?): String = sources[sourceId] ?: sources.values.first()

    private fun detailPath(sourceId: String?, id: String): String =
        when (sourceId) {
            "kdyy8" -> "/v/$id.html"
            "4kvms" -> "/play/$id"
            else -> "/anime/$id.html"
        }

    private fun playPath(sourceId: String?, id: String, playlistId: String, episode: Int): String =
        when (sourceId) {
            "kdyy8" -> "/p/$id-$playlistId-$episode.html"
            "4kvms" -> "/play/$id"
            else -> "/anime/$id/play/$playlistId/$episode.html"
        }

    fun fetchHtml(url: String, sourceId: String? = null, referer: String? = null): String {
        val conn = URL(url).openConnection() as HttpURLConnection
        conn.requestMethod = "GET"
        conn.connectTimeout = 15000
        conn.readTimeout = 30000
        conn.instanceFollowRedirects = true
        conn.setRequestProperty(
            "User-Agent",
            "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36"
        )
        conn.setRequestProperty("Accept-Language", "zh-CN,zh;q=0.9")
        conn.setRequestProperty("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8")
        conn.setRequestProperty("Referer", referer ?: baseUrl(sourceId))
        conn.connect()
        try {
            val input = if (conn.responseCode in 200..299) conn.inputStream else conn.errorStream
                ?: return ""
            return BufferedReader(InputStreamReader(input, "UTF-8")).use { it.readText() }
        } finally {
            conn.disconnect()
        }
    }

    fun fetchDetail(animeId: String, sourceId: String? = null): DetailData {
        val html = fetchHtml("${baseUrl(sourceId)}${detailPath(sourceId, animeId)}", sourceId)
        return parseDetail(html, animeId)
    }

    fun parseDetail(html: String, animeId: String): DetailData {
        val titleMatch = Regex(
            """<h1[^>]*class="[^"]*title[^"]*"[^>]*>([^<]+)</h1>""",
            RegexOption.IGNORE_CASE
        ).find(html)
        val title = titleMatch?.groupValues?.get(1)?.trim()
            ?: Regex("""<h1[^>]*>([^<]+)</h1>""", RegexOption.IGNORE_CASE)
                .find(html)?.groupValues?.get(1)?.trim()
            ?: animeId

        val cover = Regex("""data-original="([^"]+)"""", RegexOption.IGNORE_CASE)
            .find(html)?.groupValues?.get(1)
            ?: Regex("""<img[^>]+src="([^"]*upload[^"]*)"""", RegexOption.IGNORE_CASE)
                .find(html)?.groupValues?.get(1)
            ?: ""

        val grouped = LinkedHashMap<String, LinkedHashMap<Int, String>>()

        // 影视模板：/p/{id}/{playlistId}/{ep}.html
        val movieAnchorRegex = Regex(
            """href="([^"]*?/p/(\d+)-(\d+)-(\d+)\.html)"[^>]*>\s*([^<]*?)\s*</a>""",
            RegexOption.IGNORE_CASE
        )
        for (m in movieAnchorRegex.findAll(html)) {
            val playlistId = m.groupValues[3]
            val ep = m.groupValues[4].toIntOrNull() ?: continue
            val text = m.groupValues[5].trim().ifBlank { "第${ep}集" }
            grouped.getOrPut(playlistId) { LinkedHashMap() }[ep] = text
        }

        // 动漫模板：/anime/{id}/play/{playlistId}/{ep}.html
        val anchorRegex = Regex(
            """href="([^"]*?/play/(\d+)/(\d+)\.html)"[^>]*>\s*([^<]*?)\s*</a>""",
            RegexOption.IGNORE_CASE
        )
        for (m in anchorRegex.findAll(html)) {
            val playlistId = m.groupValues[2]
            val ep = m.groupValues[3].toIntOrNull() ?: continue
            val text = m.groupValues[4].trim().ifBlank { "第${ep}集" }
            grouped.getOrPut(playlistId) { LinkedHashMap() }[ep] = text
        }

        val tabRegex = Regex("""href="#playlist(\d+)"[^>]*>\s*([^<]*?)\s*</a>""", RegexOption.IGNORE_CASE)
        val tabNames = mutableMapOf<String, String>()
        for (m in tabRegex.findAll(html)) {
            tabNames[m.groupValues[1]] = m.groupValues[2].trim()
        }

        val playlists = grouped.map { (id, eps) ->
            val name = tabNames[id]?.takeIf { it.isNotBlank() } ?: "线路$id"
            PlaylistData(
                id = id,
                name = name,
                episodes = eps.entries.sortedBy { it.key }.map { EpisodeData(it.key, it.value) }
            )
        }

        return DetailData(title = title, cover = normalize(cover), playlists = playlists)
    }

    fun fetchPlayUrl(animeId: String, playlistId: String, episode: Int, sourceId: String? = null): String? {
        val url = "${baseUrl(sourceId)}${playPath(sourceId, animeId, playlistId, episode)}"
        val html = fetchHtml(url, sourceId)
        return parsePlayUrl(html)
    }

    fun parsePlayUrl(html: String): String? {
        for (marker in listOf("player_aaaa=", "MacPlayer=", "player_data=")) {
            val idx = html.indexOf(marker)
            if (idx < 0) continue
            val jsonStr = extractBalancedJson(html, idx + marker.length)
            if (jsonStr != null) {
                try {
                    val data = JSONObject(jsonStr)
                    val raw = data.optString("url").ifEmpty { data.optString("src") }
                    val decoded = decodeUrl(raw)
                    if (decoded.isNotBlank()) return decoded
                } catch (_: Exception) {
                }
            }
        }

        // 兜底：直接抓 url 字段或 video 标签
        val urlMatch = Regex("""\"url\"\s*:\s*\"([^\"]+)\"""").find(html)
        if (urlMatch != null) {
            val decoded = decodeUrl(urlMatch.groupValues[1].replace("\\/", "/").replace("\\\"", "\""))
            if (decoded.isNotBlank()) return decoded
        }
        val videoMatch = Regex(
            """<(?:video|source)[^>]+src="([^"]+)"""",
            RegexOption.IGNORE_CASE
        ).find(html)
        if (videoMatch != null) {
            val decoded = decodeUrl(videoMatch.groupValues[1])
            if (decoded.isNotBlank()) return decoded
        }
        return null
    }

    private fun extractBalancedJson(html: String, start: Int): String? {
        var depth = 0
        var inString = false
        var escaped = false
        var jsonStart = -1
        var i = start
        while (i < html.length) {
            val ch = html[i]
            if (escaped) { escaped = false; i++; continue }
            if (ch == '\\') { escaped = true; i++; continue }
            if (ch == '"') { inString = !inString; i++; continue }
            if (inString) { i++; continue }
            if (ch == '{') { if (depth == 0) jsonStart = i; depth++; i++; continue }
            if (ch == '}') {
                depth--
                if (depth == 0 && jsonStart >= 0) return html.substring(jsonStart, i + 1)
            }
            i++
        }
        return null
    }

    private fun decodeUrl(raw: String): String {
        if (raw.isBlank()) return ""
        var u = raw.replace(Regex("%u([0-9a-fA-F]{4})")) { m ->
            m.groupValues[1].toInt(16).toChar().toString()
        }
        if (u.contains('%')) {
            try { u = Uri.decode(u) } catch (_: Exception) {}
        }
        u = u.replace("mac://", "https://")
        if (u.startsWith("//")) u = "https:$u"
        return u.takeIf { it.startsWith("http") } ?: ""
    }

    private fun normalize(url: String): String {
        if (url.isBlank()) return ""
        if (url.startsWith("//")) return "https:$url"
        if (url.startsWith("mac://")) return url.replace("mac://", "https://")
        return url
    }
}
