package br.com.roubarammeucelular.activity

import android.os.Bundle
import androidx.activity.ComponentActivity
import br.com.roubarammeucelular.R
import br.com.roubarammeucelular.utils.popToast

class ProvisioningPolicyComplianceActivity: ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setResult(RESULT_OK)
        popToast(R.string.app_name)
        finish()
    }
}
