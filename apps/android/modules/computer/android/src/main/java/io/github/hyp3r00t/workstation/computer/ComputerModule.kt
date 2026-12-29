package io.github.hyp3r00t.workstation.computer

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.webkit.CookieManager
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

private const val ON_NETWORK = "onNetwork"

/** What the app needs of Android to find the owner's computer and believe it (src/lib/phone.ts). */
class ComputerModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private val networks: ConnectivityManager
    get() = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager

  private var watching: ConnectivityManager.NetworkCallback? = null

  override fun definition() = ModuleDefinition {
    Name("Computer")

    Events(ON_NETWORK)

    Function("trust") { pins: Map<String, String> ->
      HomeTrust.trust(pins)
    }

    Function("hasVpn") {
      hasVpn()
    }

    AsyncFunction("cookiesAt") { url: String ->
      CookieManager.getInstance().getCookie(url) ?: ""
    }

    AsyncFunction("setCookie") { url: String, cookie: String, promise: Promise ->
      val cookies = CookieManager.getInstance()
      cookies.setCookie(url, cookie) { kept ->
        cookies.flush()
        promise.resolve(kept == true)
      }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("scan") { promise: Promise ->
      val options = GmsBarcodeScannerOptions.Builder()
        .setBarcodeFormats(Barcode.FORMAT_QR_CODE)
        .enableAutoZoom()
        .build()
      GmsBarcodeScanning.getClient(appContext.currentActivity ?: context, options)
        .startScan()
        .addOnSuccessListener { code -> promise.resolve(code.rawValue ?: "") }
        .addOnCanceledListener { promise.resolve(null) }
        .addOnFailureListener { error -> promise.reject("NoScanner", error.message, error) }
    }

    AsyncFunction("find") { pin: String, promise: Promise ->
      Finder(context, pin) { address -> promise.resolve(address) }.start()
    }

    OnStartObserving(ON_NETWORK) {
      watch()
    }

    OnStopObserving(ON_NETWORK) {
      unwatch()
    }

    OnDestroy {
      unwatch()
    }
  }

  @Suppress("DEPRECATION")
  private fun hasVpn(): Boolean =
    networks.allNetworks.any { network ->
      networks.getNetworkCapabilities(network)?.hasTransport(NetworkCapabilities.TRANSPORT_VPN) == true
    }

  /** Every network that comes or goes, also below a VPN, which hides a change of Wi-Fi otherwise. */
  private fun watch() {
    if (watching != null) return
    val callback = object : ConnectivityManager.NetworkCallback() {
      override fun onAvailable(network: Network) = sendEvent(ON_NETWORK)
      override fun onLost(network: Network) = sendEvent(ON_NETWORK)
    }
    watching = callback
    networks.registerNetworkCallback(
      NetworkRequest.Builder()
        .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
        .removeCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN)
        .build(),
      callback,
    )
  }

  private fun unwatch() {
    watching?.let(networks::unregisterNetworkCallback)
    watching = null
  }
}
