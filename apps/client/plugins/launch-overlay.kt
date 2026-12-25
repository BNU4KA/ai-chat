    // ai-chat-launch-overlay
    if (android.os.Build.VERSION.SDK_INT >= 31 && savedInstanceState == null) {
      // The system can retire the starting window before a slow bundle has loaded.
      // Let the activity draw immediately and keep the vector on RenderThread.
      val decor = window.decorView as android.view.ViewGroup
      val cover = android.widget.ImageView(this).apply {
        setBackgroundColor(android.graphics.Color.BLACK)
        scaleType = android.widget.ImageView.ScaleType.CENTER
        setImageResource(R.drawable.splashscreen_logo)
        isClickable = true
      }
      val animation = cover.drawable as? android.graphics.drawable.Animatable
      var dismissed = false
      lateinit var listener: com.facebook.react.uimanager.util.ReactFindViewUtil.OnViewFoundListener
      val dismiss = Runnable {
        if (!dismissed) {
          dismissed = true
          com.facebook.react.uimanager.util.ReactFindViewUtil.removeViewListener(listener)
          cover.animate().alpha(0f).setDuration(160).withEndAction {
            animation?.stop()
            decor.removeView(cover)
          }.start()
        }
      }
      listener = object : com.facebook.react.uimanager.util.ReactFindViewUtil.OnViewFoundListener {
        override fun getNativeId() = "launch-content-ready"
        override fun onViewFound(view: android.view.View) {
          cover.postOnAnimation(dismiss)
        }
      }
      cover.addOnAttachStateChangeListener(object : android.view.View.OnAttachStateChangeListener {
        override fun onViewAttachedToWindow(view: android.view.View) {
          animation?.start()
        }
        override fun onViewDetachedFromWindow(view: android.view.View) {
          animation?.stop()
          cover.removeCallbacks(dismiss)
          com.facebook.react.uimanager.util.ReactFindViewUtil.removeViewListener(listener)
        }
      })
      com.facebook.react.uimanager.util.ReactFindViewUtil.addViewListener(listener)
      decor.addView(cover, -1, -1)
      cover.postDelayed(dismiss, 12000)
      splashScreen.setOnExitAnimationListener { it.remove() }
      SplashScreenManager.hide()
    }
