package io.github.hyp3r00t.workstation.computer

import android.annotation.SuppressLint
import android.net.Uri
import android.net.http.SslCertificate
import android.net.http.SslError
import android.util.Base64
import com.facebook.react.modules.network.OkHttpClientProvider
import okhttp3.OkHttpClient
import java.io.ByteArrayInputStream
import java.net.Socket
import java.security.KeyStore
import java.security.MessageDigest
import java.security.cert.CertificateException
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate
import javax.net.ssl.HostnameVerifier
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLEngine
import javax.net.ssl.SSLPeerUnverifiedException
import javax.net.ssl.TrustManager
import javax.net.ssl.TrustManagerFactory
import javax.net.ssl.X509ExtendedTrustManager

/**
 * Whom the app believes. At home the computer shows a certificate it made itself, which no authority vouches for. The
 * app knows it by its pin, the SHA-256 of its public key, which came with the QR code. Such a certificate counts only at
 * the computer's own addresses, and there no other certificate does. Everywhere else the system decides, as for any app.
 */
object HomeTrust {
  /** The pin for each address at home, such as 192.168.1.20. Empty until the app says otherwise. */
  @Volatile
  private var pins: Map<String, String> = emptyMap()

  fun trust(next: Map<String, String>) {
    pins = next.toMap()
  }

  /** What every request and socket of the app is made with. */
  fun client(): OkHttpClient {
    val builder = OkHttpClientProvider.createClientBuilder()
    val trust = PinnedOrSystem()
    val context = SSLContext.getInstance("TLS")
    context.init(null, arrayOf<TrustManager>(trust), null)
    val usual = builder.build().hostnameVerifier
    return builder
      .sslSocketFactory(context.socketFactory, trust)
      .hostnameVerifier(
        HostnameVerifier { host, session ->
          val shown = try {
            session.peerCertificates.firstOrNull() as? X509Certificate
          } catch (_: SSLPeerUnverifiedException) {
            null
          }
          val pin = shown?.let(::pinOf)
          val wanted = pins[host]
          when {
            pin == null -> false
            wanted != null -> pin == wanted
            // The computer's certificate is good at home alone.
            pins.containsValue(pin) -> false
            else -> usual.verify(host, session)
          }
        },
      )
      .build()
  }

  /** The same question from a page in the app, which the system asks only about what it does not trust itself. */
  fun allows(error: SslError): Boolean {
    val wanted = pins[Uri.parse(error.url).host ?: return false] ?: return false
    val bytes = SslCertificate.saveState(error.certificate)?.getByteArray("x509-certificate") ?: return false
    val shown = try {
      CertificateFactory.getInstance("X.509").generateCertificate(ByteArrayInputStream(bytes))
    } catch (_: CertificateException) {
      return false
    }
    return pinOf(shown as? X509Certificate ?: return false) == wanted
  }

  private fun pinOf(certificate: X509Certificate): String =
    Base64.encodeToString(
      MessageDigest.getInstance("SHA-256").digest(certificate.publicKey.encoded),
      Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP,
    )

  /** Lets a certificate pass that the system trusts, or whose pin is known. At which address it counts is asked after. */
  @SuppressLint("CustomX509TrustManager")
  private class PinnedOrSystem : X509ExtendedTrustManager() {
    private val system: X509ExtendedTrustManager = TrustManagerFactory
      .getInstance(TrustManagerFactory.getDefaultAlgorithm())
      .apply { init(null as KeyStore?) }
      .trustManagers
      .filterIsInstance<X509ExtendedTrustManager>()
      .first()

    private fun orPinned(chain: Array<out X509Certificate>?, ask: () -> Unit) {
      try {
        ask()
      } catch (error: CertificateException) {
        val shown = chain?.firstOrNull() ?: throw error
        if (!pins.containsValue(pinOf(shown))) throw error
      }
    }

    override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?) =
      orPinned(chain) { system.checkServerTrusted(chain, authType) }

    override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?, socket: Socket?) =
      orPinned(chain) { system.checkServerTrusted(chain, authType, socket) }

    override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?, engine: SSLEngine?) =
      orPinned(chain) { system.checkServerTrusted(chain, authType, engine) }

    override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?) =
      system.checkClientTrusted(chain, authType)

    override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?, socket: Socket?) =
      system.checkClientTrusted(chain, authType, socket)

    override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?, engine: SSLEngine?) =
      system.checkClientTrusted(chain, authType, engine)

    override fun getAcceptedIssuers(): Array<X509Certificate> = system.acceptedIssuers
  }
}
