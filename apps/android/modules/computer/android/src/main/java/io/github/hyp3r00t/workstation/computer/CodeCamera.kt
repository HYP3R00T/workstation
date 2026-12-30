package io.github.hyp3r00t.workstation.computer

import android.annotation.SuppressLint
import android.content.Context
import android.util.Size
import android.view.ViewGroup.LayoutParams
import androidx.camera.core.CameraSelector
import androidx.camera.core.CameraState
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.lifecycle.LifecycleOwner
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import zxingcpp.BarcodeReader

/**
 * What the back camera sees, and the QR codes in it. The app reads them itself, on the phone: no picture is kept, and
 * nothing of it leaves this view but the text of a code.
 */
@SuppressLint("ViewConstructor")
class CodeCamera(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  /** `text` is what a code says. The same one is told once. */
  private val onCode by EventDispatcher()

  /** `text` is why there is no picture, and is missing when there is one again. */
  private val onProblem by EventDispatcher()

  // The picture changes its size by itself, which React Native would not notice.
  override val shouldUseAndroidLayout = true

  private val picture = PreviewView(context).apply {
    // Drawn like any other view, so that what React Native puts over it is seen.
    implementationMode = PreviewView.ImplementationMode.COMPATIBLE
  }
  private val reader = BarcodeReader(
    BarcodeReader.Options().apply {
      formats = setOf(BarcodeReader.Format.QR_CODE)
      tryHarder = true
      tryRotate = true
      tryInvert = true
      tryDownscale = true
      maxNumberOfSymbols = 1
    },
  )
  private var reading: ExecutorService? = null
  private var stop: (() -> Unit)? = null
  private var last: String? = null

  init {
    addView(picture, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    last = null
    val coming = ProcessCameraProvider.getInstance(context)
    coming.addListener({
      // It may be closed again before the camera was there.
      if (isAttachedToWindow && stop == null)
        try {
          open(coming.get())
        } catch (error: Exception) {
          tell(reasonOf(error))
        }
    }, ContextCompat.getMainExecutor(context))
  }

  override fun onDetachedFromWindow() {
    stop?.invoke()
    stop = null
    super.onDetachedFromWindow()
  }

  private fun open(cameras: ProcessCameraProvider) {
    val screen = appContext.throwingActivity as LifecycleOwner
    val thread = Executors.newSingleThreadExecutor()
    val preview = Preview.Builder().build().apply { surfaceProvider = picture.surfaceProvider }
    val analysis = ImageAnalysis.Builder()
      .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
      // The code holds a whole link, so its squares are small: the usual 640 × 480 is too coarse from a distance.
      .setResolutionSelector(
        ResolutionSelector.Builder()
          .setResolutionStrategy(
            ResolutionStrategy(Size(1280, 720), ResolutionStrategy.FALLBACK_RULE_CLOSEST_HIGHER_THEN_LOWER),
          )
          .build(),
      )
      .build()
    analysis.setAnalyzer(thread, ::read)
    reading = thread
    stop = {
      analysis.clearAnalyzer()
      cameras.unbind(preview, analysis)
      thread.shutdown()
      reading = null
    }
    val camera = cameras.bindToLifecycle(screen, CameraSelector.DEFAULT_BACK_CAMERA, preview, analysis)
    camera.cameraInfo.cameraState.observe(screen) { state ->
      val error = state.error
      // Of an earlier opening, whose thread is over.
      if (reading !== thread) return@observe
      if (error != null) tell(reasonOf(error)) else if (state.type == CameraState.Type.OPEN) tell(null)
    }
  }

  private fun read(image: ImageProxy) {
    val text = try {
      image.use { reader.read(it) }.firstOrNull { it.error == null }?.text
    } catch (error: Exception) {
      post { tell(reasonOf(error)) }
      null
    }
    if (text.isNullOrEmpty()) return
    post {
      if (text != last && isAttachedToWindow) {
        last = text
        onCode(mapOf("text" to text))
      }
    }
  }

  private fun tell(problem: String?) =
    onProblem(if (problem == null) emptyMap() else mapOf("text" to problem))

  private fun reasonOf(error: Throwable): String = (error.cause ?: error).let { it.message ?: it.javaClass.simpleName }

  private fun reasonOf(error: CameraState.StateError): String =
    when (error.code) {
      CameraState.ERROR_CAMERA_IN_USE, CameraState.ERROR_MAX_CAMERAS_IN_USE -> "Another app is using it."
      CameraState.ERROR_CAMERA_DISABLED -> "This phone does not let apps use it."
      CameraState.ERROR_DO_NOT_DISTURB_MODE_ENABLED -> "Do Not Disturb is on. Turn it off and try again."
      else -> error.cause?.let(::reasonOf) ?: "Android gave error ${error.code}."
    }
}
