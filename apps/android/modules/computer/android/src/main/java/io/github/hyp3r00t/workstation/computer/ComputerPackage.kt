package io.github.hyp3r00t.workstation.computer

import android.app.Application
import android.content.Context
import com.facebook.react.modules.network.OkHttpClientProvider
import expo.modules.core.interfaces.ApplicationLifecycleListener
import expo.modules.core.interfaces.Package
import com.reactnativecommunity.webview.RNCWebViewClient

/** Puts the check of the computer's certificate in place before anything in the app makes a connection. */
class ComputerPackage : Package {
  override fun createApplicationLifecycleListeners(context: Context): List<ApplicationLifecycleListener> =
    listOf(object : ApplicationLifecycleListener {
      override fun onCreate(application: Application) {
        OkHttpClientProvider.setOkHttpClientFactory { HomeTrust.client() }
        RNCWebViewClient.sslTrust = RNCWebViewClient.SslTrust { error -> HomeTrust.allows(error) }
      }
    })
}
