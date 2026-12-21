package br.com.roubarammeucelular.activity

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.res.stringResource
import br.com.roubarammeucelular.MyApplication
import br.com.roubarammeucelular.R
import br.com.roubarammeucelular.ui.ConfirmTextButton
import br.com.roubarammeucelular.ui.theme.OwnDroidTheme

class CheckPolicyComplianceActivity: ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        val myApp = application as MyApplication
        setContent {
            val theme by myApp.container.themeState.collectAsState()
            OwnDroidTheme(theme) {
                AlertDialog(
                    text = {
                        Text(stringResource(R.string.info_personal_apps_suspended))
                    },
                    confirmButton = {
                        ConfirmTextButton(onClick = ::finish)
                    },
                    onDismissRequest = {
                        finish()
                    }
                )
            }
        }
    }
}
