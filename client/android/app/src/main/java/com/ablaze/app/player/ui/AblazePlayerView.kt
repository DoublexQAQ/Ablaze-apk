package com.ablaze.app.player.ui

import android.app.Activity
import android.app.AlertDialog
import android.content.ContentValues
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.media.AudioManager
import android.os.BatteryManager
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.util.AttributeSet
import android.view.Gravity
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.BaseAdapter
import android.widget.FrameLayout
import android.widget.GridView
import android.widget.ImageButton
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.SeekBar
import android.widget.TextView
import android.widget.Toast
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView as ExoPlayerView
import com.ablaze.app.R
import com.ablaze.app.player.controller.PlayerController
import com.ablaze.app.player.model.Episode
import java.util.Locale
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.roundToLong

/**
 * 播放器主视图
 * 布局/层级参照 EasyBangumi-main 的 FullScreen 播放器：
 * 顶栏 / 右侧工具栏 / 底栏 / 锁定按钮 / 右侧滑面板，位置不额外堆叠组件。
 */
class AblazePlayerView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
    defStyleAttr: Int = 0
) : FrameLayout(context, attrs, defStyleAttr), GestureController.GestureListener {

    // 子视图
    private val exoPlayerView: ExoPlayerView
    private val topBar: View
    private val titleText: TextView
    private val batteryIcon: ImageView
    private val batteryText: TextView
    private val backBtn: ImageButton
    private val moreBtn: ImageButton
    private val favoriteBtn: ImageButton
    private val rhsBar: View
    private val screenshotBtn: ImageButton
    private val recordBtn: ImageButton
    private val controlBar: View
    private val playPauseBtn: ImageButton
    private val nextBtn: ImageButton
    private val speedBtn: TextView
    private val episodeBtn: TextView
    private val fullscreenBtn: ImageButton
    private val seekBar: SeekBar
    private val currentTimeText: TextView
    private val totalTimeText: TextView
    private val lockBtn: ImageButton
    private val brightnessIcon: View
    private val brightnessText: TextView
    private val volumeIcon: View
    private val volumeText: TextView
    private val seekIndicator: TextView
    private val loadingOverlay: View
    private val retryOverlay: View
    private val retryMessage: TextView
    private val retryBtn: View

    // 右侧滑面板
    private val sidePanel: FrameLayout
    private val panelList: LinearLayout

    // 控制器
    private var controller: PlayerController? = null
    private val gestureController = GestureController(context, this)
    private val handler = Handler(Looper.getMainLooper())
    private var hideRunnable: Runnable? = null
    private var batteryRunnable = Runnable {}
    private var isControlsVisible = true
    private var isSeeking = false
    private var isLocked = false

    // 当前选择项
    private var currentSpeed = 1.0f
    private var currentScale = AspectRatioFrameLayout.RESIZE_MODE_FIT
    private var episodes = emptyList<Episode>()
    private var currentEpisode = 1
    private var panelType = PanelType.NONE
    private var speedBeforeLongPress = 1.0f

    private val speedOptions = listOf(
        3.0f to "3.0X",
        2.75f to "2.75X",
        2.5f to "2.5X",
        2.0f to "2.0X",
        1.5f to "1.5X",
        1.25f to "1.25X",
        1.0f to "1.0X",
        0.75f to "0.75X",
        0.5f to "0.5X"
    )
    private val scaleOptions = listOf(
        0 to "默认",
        1 to "16:9",
        2 to "4:3",
        3 to "充满屏幕（拉伸）",
        4 to "原始尺寸",
        5 to "充满屏幕（裁剪）",
        6 to "自动模式"
    )

    private enum class PanelType { NONE, SPEED, EPISODE, SCALE }

    // 亮度/音量
    private val audioManager: AudioManager = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    private var maxVolume = 0
    private var systemBrightness = 0f

    // 回调
    var onBackPressed: (() -> Unit)? = null
    var onLockRequested: (() -> Unit)? = null
    var onNextRequested: (() -> Unit)? = null
    var onFavoriteRequested: (() -> Unit)? = null
    var onFullscreenRequested: (() -> Unit)? = null
    var onRecordRequested: (() -> Unit)? = null
    var onNoEpisodesRequested: (() -> Unit)? = null
    var onSpeedSelected: ((Float) -> Unit)? = null
    var onScaleSelected: ((Int) -> Unit)? = null
    var onEpisodeSelected: ((Int) -> Unit)? = null

    init {
        LayoutInflater.from(context).inflate(R.layout.ablaze_player_view, this, true)
        exoPlayerView = findViewById(R.id.exo_player_view)
        topBar = findViewById(R.id.player_top_bar)
        titleText = findViewById(R.id.player_title)
        batteryIcon = findViewById(R.id.player_battery_icon)
        batteryText = findViewById(R.id.player_battery_text)
        backBtn = findViewById(R.id.player_back)
        moreBtn = findViewById(R.id.player_more)
        favoriteBtn = findViewById(R.id.player_favorite)
        rhsBar = findViewById(R.id.player_rhs_bar)
        screenshotBtn = findViewById(R.id.player_screenshot)
        recordBtn = findViewById(R.id.player_record)
        controlBar = findViewById(R.id.player_control_bar)
        playPauseBtn = findViewById(R.id.player_play_pause)
        nextBtn = findViewById(R.id.player_next)
        speedBtn = findViewById(R.id.player_speed)
        episodeBtn = findViewById(R.id.player_episodes)
        fullscreenBtn = findViewById(R.id.player_fullscreen)
        seekBar = findViewById(R.id.player_seekbar)
        currentTimeText = findViewById(R.id.player_current_time)
        totalTimeText = findViewById(R.id.player_total_time)
        lockBtn = findViewById(R.id.player_lock)
        brightnessIcon = findViewById(R.id.player_brightness_icon)
        brightnessText = findViewById(R.id.player_brightness_text)
        volumeIcon = findViewById(R.id.player_volume_icon)
        volumeText = findViewById(R.id.player_volume_text)
        seekIndicator = findViewById(R.id.player_seek_indicator)
        loadingOverlay = findViewById(R.id.player_loading_overlay)
        retryOverlay = findViewById(R.id.player_retry_overlay)
        retryMessage = findViewById(R.id.player_retry_message)
        retryBtn = findViewById(R.id.player_retry_btn)

        sidePanel = findViewById(R.id.player_side_panel)
        panelList = findViewById(R.id.player_panel_list)

        val panelWidth = max(dp(180), resources.displayMetrics.widthPixels / 4)
        (sidePanel.layoutParams as FrameLayout.LayoutParams).width = panelWidth

        maxVolume = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
        gestureController.attach(this) { x, y ->
        fun hit(v: View): Boolean = v.isShown && x >= v.left && x <= v.right && y >= v.top && y <= v.bottom
        // 控制栏隐藏后不再拦截触摸，避免点击/滑动被不可见区域吞掉
        if (!isControlsVisible) return@attach sidePanel.isShown
        hit(topBar) || hit(controlBar) || hit(sidePanel) || hit(lockBtn) || hit(rhsBar)
    }
        setupListeners()
        updateBattery()
        batteryRunnable = Runnable {
            updateBattery()
            handler.postDelayed(batteryRunnable, 30000)
        }
        handler.postDelayed(batteryRunnable, 30000)
        setLocked(false)
    }

    override fun onDetachedFromWindow() {
        handler.removeCallbacks(batteryRunnable)
        hideRunnable?.let(handler::removeCallbacks)
        super.onDetachedFromWindow()
    }

    fun bind(ctrl: PlayerController) {
        controller = ctrl
        scheduleHideControls()
    }

    fun updateTitle(title: String, episode: Int, episodeTitle: String) {
        titleText.text = title
        currentEpisode = episode
    }

    fun updateTitle(title: String, episode: Int) {
        updateTitle(title, episode, "第${episode}集")
    }

    fun updateEpisodes(list: List<Episode>, current: Int) {
        episodes = list
        currentEpisode = current
    }

    /** 设置 ExoPlayer 到 PlayerView */
    fun setPlayer(player: androidx.media3.common.Player) {
        exoPlayerView.player = player
        exoPlayerView.useController = false // 隐藏原生 UI，用自定义控件
    }

    fun setResizeMode(mode: Int) {
        exoPlayerView.resizeMode = mode
        currentScale = when (mode) {
            AspectRatioFrameLayout.RESIZE_MODE_FILL -> 3
            AspectRatioFrameLayout.RESIZE_MODE_ZOOM -> 5
            else -> 0
        }
    }

    fun setFavorite(favorited: Boolean) {
        favoriteBtn.setImageResource(if (favorited) R.drawable.ic_star else R.drawable.ic_star_border)
    }

    fun updatePlayPause(isPlaying: Boolean) {
        playPauseBtn.setImageResource(
            if (isPlaying) R.drawable.ic_pause else R.drawable.ic_play
        )
    }

    fun updateTime(current: Long, total: Long, buffered: Long = 0L) {
        currentTimeText.text = formatTime(current)
        totalTimeText.text = formatTime(total)
        if (!isSeeking && total > 0) {
            val maxMs = total.toInt().coerceAtLeast(1)
            seekBar.max = maxMs
            seekBar.secondaryProgress = buffered.toInt().coerceIn(0, maxMs)
            seekBar.progress = current.toInt().coerceIn(0, maxMs)
        }
    }

    fun setCurrentSpeed(speed: Float) {
        currentSpeed = speed
        speedBtn.text = "倍速"
    }

    fun updateLoading(loading: Boolean) {
        loadingOverlay.visibility = if (loading) VISIBLE else GONE
    }

    // ========== 控制锁 ==========

    fun setLocked(locked: Boolean) {
        isLocked = locked
        lockBtn.setImageResource(if (locked) R.drawable.ic_lock else R.drawable.ic_lock_open)
        gestureController.setLocked(locked)
        if (locked) {
            hideControls()
            hideSidePanel()
            lockBtn.alpha = 1f
        } else {
            showControls()
        }
    }

    fun isLocked(): Boolean = isLocked

    // ========== 右侧滑面板 ==========

    fun showSpeedPanel() {
        panelType = PanelType.SPEED
        renderPanel(speedOptions.map { (speed, label) ->
            label to (abs(speed - currentSpeed) < 0.01f)
        }) { label ->
            speedOptions.find { it.second == label }?.first?.let { speed -> onSpeedSelected?.invoke(speed) }
            hideSidePanel()
        }
        sidePanel.visibility = VISIBLE
    }

    fun showEpisodePanel() {
        if (episodes.isEmpty()) {
            onNoEpisodesRequested?.invoke()
            return
        }
        panelType = PanelType.EPISODE
        renderPanel(episodes.map { ep ->
            val label = ep.title.ifBlank { "第${ep.index}集" }
            label to (ep.index == currentEpisode)
        }) { label ->
            episodes.find { ep ->
                (ep.title.ifBlank { "第${ep.index}集" }) == label
            }?.index?.let { epIndex -> onEpisodeSelected?.invoke(epIndex) }
            hideSidePanel()
        }
        sidePanel.visibility = VISIBLE
    }

    fun showScalePanel() {
        panelType = PanelType.SCALE
        renderPanel(scaleOptions.map { (mode, label) ->
            label to (modeToResizeMode(mode) == currentScale)
        }) { label ->
            scaleOptions.find { it.second == label }?.first?.let { mode ->
                onScaleSelected?.invoke(mode)
            }
            hideSidePanel()
        }
        sidePanel.visibility = VISIBLE
    }

    fun hideSidePanel() {
        sidePanel.visibility = GONE
        panelType = PanelType.NONE
    }

    fun isSidePanelOpen(): Boolean = sidePanel.visibility == VISIBLE

    private fun renderPanel(items: List<Pair<String, Boolean>>, onClick: (String) -> Unit) {
        panelList.removeAllViews()
        for ((label, selected) in items) {
            val tv = TextView(context).apply {
                text = label
                textSize = 14f
                gravity = Gravity.CENTER
                maxLines = 1
                setTextColor(if (selected) 0xFF0083FF.toInt() else Color.WHITE)
                setPadding(dp(8), dp(12), dp(8), dp(12))
                setBackgroundResource(
                    if (selected) R.drawable.player_option_selected_bg
                    else R.drawable.player_option_bg
                )
                setOnClickListener { onClick(label) }
            }
            val lp = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            )
            lp.setMargins(dp(8), dp(4), dp(8), dp(4))
            panelList.addView(tv, lp)
        }
    }

    private fun modeToResizeMode(mode: Int): Int = when (mode) {
        3 -> AspectRatioFrameLayout.RESIZE_MODE_FILL
        5 -> AspectRatioFrameLayout.RESIZE_MODE_ZOOM
        else -> AspectRatioFrameLayout.RESIZE_MODE_FIT
    }

    /** 播放失败：展示可直接重试的自定义 UI */
    fun showRetryDialog(message: String, onRetry: () -> Unit) {
        retryMessage.text = message
        retryBtn.setOnClickListener { onRetry() }
        updateLoading(false)
        retryOverlay.visibility = VISIBLE
    }

    fun hideRetry() {
        retryOverlay.visibility = GONE
    }

    /** 显示错误提示 */
    fun showError(message: String) {
        AlertDialog.Builder(context)
            .setTitle("播放错误")
            .setMessage(message)
            .setPositiveButton("确定") { _, _ -> onBackPressed?.invoke() }
            .setCancelable(false)
            .show()
    }

    private fun setupListeners() {
        backBtn.setOnClickListener { onBackPressed?.invoke() }
        moreBtn.setOnClickListener { showScalePanel() }
        favoriteBtn.setOnClickListener { onFavoriteRequested?.invoke() }
        lockBtn.setOnClickListener { onLockRequested?.invoke() }
        screenshotBtn.setOnClickListener { saveScreenshot() }
        recordBtn.setOnClickListener {
            onRecordRequested?.invoke()
            Toast.makeText(context, "录制功能暂未接入", Toast.LENGTH_SHORT).show()
        }
        episodeBtn.setOnClickListener { showEpisodePanel() }
        speedBtn.setOnClickListener { showSpeedPanel() }
        fullscreenBtn.setOnClickListener { onFullscreenRequested?.invoke() }

        playPauseBtn.setOnClickListener {
            controller?.togglePlay()
            scheduleHideControls()
        }
        nextBtn.setOnClickListener { onNextRequested?.invoke() }

        seekBar.setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
            override fun onProgressChanged(sb: SeekBar?, progress: Int, fromUser: Boolean) {
                if (fromUser) {
                    currentTimeText.text = formatTime(progress.toLong())
                    seekIndicator.text = formatTime(progress.toLong())
                }
            }

            override fun onStartTrackingTouch(sb: SeekBar?) {
                isSeeking = true
                hideRunnable?.let(handler::removeCallbacks)
            }

            override fun onStopTrackingTouch(sb: SeekBar?) {
                controller?.seekTo((sb?.progress ?: 0).toLong())
                isSeeking = false
                scheduleHideControls()
            }
        })
    }

    private fun updateBattery() {
        val bm = context.getSystemService(Context.BATTERY_SERVICE) as? BatteryManager ?: return
        val level = bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
        val status = bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_STATUS)
        val charging = status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL
        batteryIcon.setImageResource(if (charging) R.drawable.ic_battery_charging else R.drawable.ic_battery)
        batteryText.text = if (level in 0..100) "$level%" else "--%"
    }

    private fun saveScreenshot() {
        val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        draw(Canvas(bitmap))
        var saved = false
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                val values = ContentValues().apply {
                    put(MediaStore.Images.Media.DISPLAY_NAME, "Ablaze_${System.currentTimeMillis()}.jpg")
                    put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg")
                    put(MediaStore.Images.Media.RELATIVE_PATH, "${Environment.DIRECTORY_PICTURES}/Ablaze")
                }
                val uri = context.contentResolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values)
                if (uri != null) {
                    context.contentResolver.openOutputStream(uri)?.use { out ->
                        bitmap.compress(Bitmap.CompressFormat.JPEG, 95, out)
                    }
                    saved = true
                }
            } else {
                saved = MediaStore.Images.Media.insertImage(
                    context.contentResolver, bitmap, "Ablaze_${System.currentTimeMillis()}", null
                ) != null
            }
        } catch (_: Exception) {
        }
        Toast.makeText(context, if (saved) "截图已保存" else "截图保存失败", Toast.LENGTH_SHORT).show()
    }

    // ========== 手势回调 ==========

    override fun onSingleTap() {
        if (isSidePanelOpen()) {
            hideSidePanel()
            return
        }
        toggleControls()
    }

    override fun onDoubleTap() {
        if (isLocked) return
        controller?.togglePlay()
    }

    override fun onLongPressStart() {
        if (isLocked) return
        speedBeforeLongPress = currentSpeed
        onSpeedSelected?.invoke(2.0f)
    }

    override fun onLongPressEnd() {
        if (isLocked) return
        onSpeedSelected?.invoke(speedBeforeLongPress)
    }

    override fun onSwipeLeft(delta: Float) {
        if (isLocked) return
        systemBrightness = (context as? Activity)?.window?.attributes?.screenBrightness ?: 0.5f
        systemBrightness = (systemBrightness + delta).coerceIn(0.01f, 1.0f)
        (context as? Activity)?.window?.attributes = (context as Activity).window.attributes.apply {
            screenBrightness = systemBrightness
        }
        brightnessIcon.visibility = VISIBLE
        val pct = (systemBrightness * 100).roundToLong()
        brightnessText.text = "亮度 $pct%"
        brightnessText.visibility = VISIBLE
        handler.removeCallbacks(brightnessHideRunnable)
        handler.postDelayed(brightnessHideRunnable, 1500)
    }

    override fun onSwipeRight(delta: Float) {
        if (isLocked) return
        val current = audioManager.getStreamVolume(AudioManager.STREAM_MUSIC)
        val newVol = (current + delta * maxVolume).roundToLong().toInt().coerceIn(0, maxVolume)
        audioManager.setStreamVolume(AudioManager.STREAM_MUSIC, newVol, 0)
        volumeIcon.visibility = VISIBLE
        volumeText.text = "音量 ${(newVol * 100 / maxVolume)}%"
        volumeText.visibility = VISIBLE
        handler.removeCallbacks(volumeHideRunnable)
        handler.postDelayed(volumeHideRunnable, 1500)
    }

    private var swipeSeekTarget = -1L

    override fun onSwipeHorizontal(delta: Float, startX: Float, startY: Float) {
        if (isLocked) return
        val total = controller?.playerState?.value?.duration ?: 0L
        if (total <= 0) return
        isSeeking = true
        hideRunnable?.let(handler::removeCallbacks)
        seekIndicator.visibility = VISIBLE
        val current = controller?.playerState?.value?.currentPosition ?: 0L
        val barParent = seekBar.parent as? View
        val barLeft = (barParent?.left ?: 0) + seekBar.left
        val barTop = (barParent?.top ?: 0) + seekBar.top
        val onSeekBar = seekBar.width > 0 && startY >= barTop && startY <= barTop + seekBar.height
        val newPos = if (onSeekBar) {
            val px = (startX - barLeft + delta).coerceIn(0f, seekBar.width.toFloat())
            (px / seekBar.width * total).toLong()
        } else {
            val base = if (swipeSeekTarget >= 0) swipeSeekTarget else current
            (base + (delta / max(1f, width.toFloat()) * total).roundToLong()).coerceIn(0L, total)
        }.coerceIn(0L, total)
        swipeSeekTarget = newPos
        seekBar.progress = newPos.toInt().coerceIn(0, seekBar.max.coerceAtLeast(1))
        currentTimeText.text = formatTime(newPos)
        seekIndicator.text = "${formatTime(newPos)} / ${formatTime(total)}"
    }

    override fun onSwipeHorizontalEnd() {
        if (isLocked) return
        seekIndicator.visibility = GONE
        if (swipeSeekTarget >= 0) {
            controller?.seekTo(swipeSeekTarget)
            seekBar.progress = swipeSeekTarget.toInt().coerceIn(0, seekBar.max.coerceAtLeast(1))
            currentTimeText.text = formatTime(swipeSeekTarget)
            swipeSeekTarget = -1L
        }
        isSeeking = false
        scheduleHideControls()
    }

    private val brightnessHideRunnable = Runnable {
        brightnessIcon.visibility = GONE
        brightnessText.visibility = GONE
    }
    private val volumeHideRunnable = Runnable {
        volumeIcon.visibility = GONE
        volumeText.visibility = GONE
    }

    // ========== 控制栏显隐 ==========

    fun toggleControls() {
        if (isControlsVisible) hideControls() else showControls()
    }

    fun showControls() {
        isControlsVisible = true
        topBar.animate().alpha(1f).translationY(0f).start()
        controlBar.animate().alpha(1f).translationY(0f).start()
        rhsBar.animate().alpha(1f).translationX(0f).start()
        lockBtn.animate().alpha(1f).start()
        scheduleHideControls()
    }

    fun hideControls() {
        isControlsVisible = false
        topBar.animate().alpha(0f).translationY(-topBar.height.toFloat()).start()
        controlBar.animate().alpha(0f).translationY(controlBar.height.toFloat()).start()
        rhsBar.animate().alpha(0f).translationX(rhsBar.width.toFloat()).start()
        if (!isLocked) {
            lockBtn.animate().alpha(0f).start()
        }
        hideRunnable?.let(handler::removeCallbacks)
    }

    private fun scheduleHideControls() {
        hideRunnable?.let(handler::removeCallbacks)
        hideRunnable = Runnable { hideControls() }
        handler.postDelayed(hideRunnable!!, 4000)
    }

    // ========== 工具 ==========

    private fun dp(value: Int): Int =
        (value * resources.displayMetrics.density).toInt()

    private fun formatTime(ms: Long): String {
        val totalSec = ms / 1000
        val min = totalSec / 60
        val sec = totalSec % 60
        return String.format(Locale.getDefault(), "%02d:%02d", min, sec)
    }
}
