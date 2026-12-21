package br.com.roubarammeucelular

import android.os.Bundle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.fragment.app.FragmentActivity
import br.com.roubarammeucelular.feature.applications.AppInstaller
import br.com.roubarammeucelular.feature.applications.AppInstallerViewModel
import br.com.roubarammeucelular.ui.theme.OwnDroidTheme
import br.com.roubarammeucelular.utils.viewModelFactory

class AppInstallerActivity : FragmentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        val myApp = application as MyApplication
        val vm by viewModels<AppInstallerViewModel> {
            viewModelFactory {
                AppInstallerViewModel(myApp, myApp.container.settingsRepo)
            }
        }
        vm.initialize(intent)
        val themeState = myApp.container.themeState
        setContent {
            val theme by themeState.collectAsState()
            OwnDroidTheme(theme) {
                AppInstaller(vm)
            }
        }
    }
}
