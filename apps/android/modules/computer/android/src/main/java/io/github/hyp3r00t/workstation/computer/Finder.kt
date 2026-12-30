package io.github.hyp3r00t.workstation.computer

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.Build
import android.os.Handler
import android.os.Looper
import java.net.Inet4Address

private const val KIND = "_workstation._tcp"
private const val LONGEST_MS = 4000L

/**
 * Looks on the network for the computer with this pin (apps/core/src/http/announce.ts), which may have another address
 * than the last time. Anyone can claim the pin here; whether it is the computer shows when the app connects.
 */
class Finder(context: Context, private val pin: String, private val done: (String?) -> Unit) {
  private val network = context.getSystemService(Context.NSD_SERVICE) as NsdManager
  private val main = Handler(Looper.getMainLooper())
  private val found = ArrayDeque<NsdServiceInfo>()
  private var asking = false
  private var over = false
  private var looks = false

  private val looking = object : NsdManager.DiscoveryListener {
    override fun onDiscoveryStarted(kind: String?) = onMain {
      looks = true
      // It ended before it began.
      if (over) stop()
    }

    override fun onServiceFound(info: NsdServiceInfo) = onMain {
      found.addLast(info)
      askNext()
    }

    override fun onStartDiscoveryFailed(kind: String?, code: Int) = onMain { end(null) }
    override fun onStopDiscoveryFailed(kind: String?, code: Int) = Unit
    override fun onDiscoveryStopped(kind: String?) = Unit
    override fun onServiceLost(info: NsdServiceInfo) = Unit
  }

  fun start() = onMain {
    main.postDelayed({ end(null) }, LONGEST_MS)
    network.discoverServices(KIND, NsdManager.PROTOCOL_DNS_SD, looking)
  }

  private fun onMain(work: () -> Unit) {
    main.post(work)
  }

  /** One at a time, as older versions of Android ask. */
  @Suppress("DEPRECATION")
  private fun askNext() {
    if (over || asking) return
    val next = found.removeFirstOrNull() ?: return
    asking = true
    network.resolveService(
      next,
      object : NsdManager.ResolveListener {
        override fun onServiceResolved(info: NsdServiceInfo) = onMain {
          asking = false
          val address = addressOf(info)
          if (address != null && info.attributes["pin"]?.toString(Charsets.UTF_8) == pin) end(address)
          else askNext()
        }

        override fun onResolveFailed(info: NsdServiceInfo, code: Int) = onMain {
          asking = false
          askNext()
        }
      },
    )
  }

  @Suppress("DEPRECATION")
  private fun addressOf(info: NsdServiceInfo): String? {
    val all = if (Build.VERSION.SDK_INT >= 34) info.hostAddresses else listOfNotNull(info.host)
    val address = all.filterIsInstance<Inet4Address>().firstOrNull() ?: return null
    return "${address.hostAddress}:${info.port}"
  }

  private fun stop() {
    try {
      network.stopServiceDiscovery(looking)
    } catch (_: IllegalArgumentException) {
      // It stopped by itself.
    }
  }

  private fun end(address: String?) {
    if (over) return
    over = true
    if (looks) stop()
    done(address)
  }
}
