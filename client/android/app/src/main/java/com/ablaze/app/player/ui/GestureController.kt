package com.ablaze.app.player.ui

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.view.GestureDetector
import android.view.MotionEvent
import android.view.View
import android.util.Log
import kotlin.math.abs

/**
 * 手势控制器
 * 职责：单击控制栏、双击播放/暂停、长按 2 倍速、滑动调节亮度/音量/进度。
 */
class GestureController(
    private val context: Context,
    private val listener: GestureListener
) {
    interface GestureListener {
        fun onSingleTap()
        fun onDoubleTap()
        fun onSwipeLeft(delta: Float)
        fun onSwipeRight(delta: Float)
        fun onSwipeHorizontal(delta: Float, startX: Float, startY: Float)
        fun onSwipeHorizontalEnd()
        fun onLongPressStart()
        fun onLongPressEnd()
    }

    private var swipeMode = SwipeMode.NONE
    private var startX = 0f
    private var startY = 0f
    private var gestureStartX = 0f
    private var gestureStartY = 0f
    private var accumulatedSeek = 0f
    private var locked = false
    private var longPressTriggered = false
    private val screenWidth = context.resources.displayMetrics.widthPixels
    private val handler = Handler(Looper.getMainLooper())
    private val longPressRunnable = Runnable {
        if (!locked) {
            longPressTriggered = true
            listener.onLongPressStart()
        }
    }

    private enum class SwipeMode { NONE, LEFT_BRIGHTNESS, RIGHT_VOLUME, HORIZONTAL_SEEK }

    private val gestureDetector = GestureDetector(context, object : GestureDetector.SimpleOnGestureListener() {
        override fun onSingleTapConfirmed(e: MotionEvent): Boolean {
            listener.onSingleTap()
            return true
        }

        override fun onDoubleTap(e: MotionEvent): Boolean {
            listener.onDoubleTap()
            return true
        }
    })

    fun setLocked(locked: Boolean) {
        this.locked = locked
        if (locked) {
            handler.removeCallbacks(longPressRunnable)
            if (longPressTriggered) {
                longPressTriggered = false
                listener.onLongPressEnd()
            }
        }
    }

    fun attach(view: View) {
        attach(view, interceptTouch = null)
    }

    /**
     * interceptTouch 返回 true 时把触摸交给子控件（SeekBar/按钮/面板等），
     * 不参与播放器手势，保证进度条可以正常拖动。
     */
    fun attach(view: View, interceptTouch: ((Float, Float) -> Boolean)?) {
        view.setOnTouchListener { _, event ->
            if (interceptTouch?.invoke(event.x, event.y) == true) {
                return@setOnTouchListener false
            }
            if (locked) {
                when (event.action) {
                    MotionEvent.ACTION_DOWN -> {
                        startX = event.x
                        startY = event.y
                    }
                    MotionEvent.ACTION_UP -> {
                        if (abs(event.x - startX) < 24 && abs(event.y - startY) < 24) {
                            listener.onSingleTap()
                        }
                    }
                }
                return@setOnTouchListener true
            }

            gestureDetector.onTouchEvent(event)

            when (event.action) {
                MotionEvent.ACTION_DOWN -> {
                    startX = event.x
                    startY = event.y
                    gestureStartX = event.x
                    gestureStartY = event.y
                    swipeMode = SwipeMode.NONE
                    accumulatedSeek = 0f
                    longPressTriggered = false
                    handler.removeCallbacks(longPressRunnable)
                    handler.postDelayed(longPressRunnable, 500)
                }

                MotionEvent.ACTION_MOVE -> {
                    if (longPressTriggered) {
                        return@setOnTouchListener true
                    }
                    val dx = event.x - startX
                    val dy = event.y - startY

                    if (swipeMode == SwipeMode.NONE && (abs(dx) > 15 || abs(dy) > 15)) {
                        swipeMode = when {
                            abs(dx) > abs(dy) -> SwipeMode.HORIZONTAL_SEEK
                            startX < screenWidth / 2 -> SwipeMode.LEFT_BRIGHTNESS
                            else -> SwipeMode.RIGHT_VOLUME
                        }
                        handler.removeCallbacks(longPressRunnable)
                    }

                    when (swipeMode) {
                        SwipeMode.LEFT_BRIGHTNESS -> {
                            val delta = -dy / view.height
                            listener.onSwipeLeft(delta)
                        }
                        SwipeMode.RIGHT_VOLUME -> {
                            val delta = -dy / view.height
                            listener.onSwipeRight(delta)
                        }
                        SwipeMode.HORIZONTAL_SEEK -> {
                            accumulatedSeek += dx
                            listener.onSwipeHorizontal(dx, gestureStartX, gestureStartY)
                            Log.i("Ablaze", "gesture HORIZONTAL_SEEK dx=" + dx + " acc=" + accumulatedSeek)
                        }
                        SwipeMode.NONE -> {}
                    }

                    startX = event.x
                    startY = event.y
                }

                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    handler.removeCallbacks(longPressRunnable)
                    if (longPressTriggered) {
                        listener.onLongPressEnd()
                        longPressTriggered = false
                        swipeMode = SwipeMode.NONE
                        return@setOnTouchListener true
                    }
                    if (swipeMode == SwipeMode.HORIZONTAL_SEEK) {
                        listener.onSwipeHorizontalEnd()
                        Log.i("Ablaze", "gesture HORIZONTAL_SEEK END acc=" + accumulatedSeek)
                    }
                    swipeMode = SwipeMode.NONE
                }
            }
            true
        }
    }
}
