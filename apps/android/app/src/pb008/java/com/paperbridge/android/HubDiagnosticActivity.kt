package com.paperbridge.android

import android.app.Activity
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.text.InputType
import android.view.View
import android.view.WindowInsets
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import java.io.IOException
import java.net.SocketTimeoutException
import java.net.URL
import javax.net.ssl.HttpsURLConnection
import javax.net.ssl.SSLException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONException
import org.json.JSONObject

class HubDiagnosticActivity : Activity() {
    private var pending: Job? = null
    private lateinit var button: Button
    private lateinit var status: TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val padding = (16 * resources.displayMetrics.density).toInt()
        val column = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(padding, padding, padding, padding)
        }
        val scroll = ScrollView(this).apply { addView(column) }
        if (Build.VERSION.SDK_INT >= 30) {
            scroll.setOnApplyWindowInsetsListener { view, insets ->
                val bars = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
                insets
            }
        }
        setContentView(scroll)

        val address = EditText(this).apply {
            hint = "https://<Hub IP>:8443"
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
            setSingleLine()
        }
        val token = EditText(this).apply {
            hint = "临时凭证"
            setSingleLine()
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
            isSaveEnabled = false
            importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO
        }
        status = TextView(this).apply { text = "尚未检查" }
        button = Button(this).apply {
            text = "检查 Hub 连接"
            setOnClickListener { check(address.text.toString().trim(), token.text.toString().trim()) }
        }
        column.addView(TextView(this).apply { text = "Hub 连接诊断"; textSize = 22f })
        column.addView(address)
        column.addView(token)
        column.addView(button)
        column.addView(status)
    }

    override fun onPause() {
        if (pending?.isActive == true) {
            pending?.cancel()
            status.text = "本次检查已中止，可以重新检查"
            button.isEnabled = true
        }
        super.onPause()
    }

    private fun check(origin: String, token: String) {
        val ip = Regex("""https://([0-9]{1,3}(?:\.[0-9]{1,3}){3}):8443""")
            .matchEntire(origin)?.groupValues?.get(1)
        if (ip == null || ip.split('.').any { it.toInt() > 255 || it != it.toInt().toString() }) {
            status.text = "请输入 HTTPS 地址，例如 https://192.168.1.50:8443"
            return
        }
        button.isEnabled = false
        status.text = "连接中…"
        val start = SystemClock.elapsedRealtime()
        pending = CoroutineScope(Dispatchers.Main).launch {
            val result = withTimeoutOrNull(6_000) {
                withContext(Dispatchers.IO) { probe(origin, token) }
            } ?: "连接超时"
            currentCoroutineContext().ensureActive()
            status.text = "$result · ${SystemClock.elapsedRealtime() - start} ms"
            button.isEnabled = true
        }
    }

    private fun probe(origin: String, token: String): String {
        val connection = URL("$origin/v1/connection-check").openConnection() as HttpsURLConnection
        return try {
            connection.connectTimeout = 2_500
            connection.readTimeout = 2_500
            connection.instanceFollowRedirects = false
            connection.useCaches = false
            if (token.isNotEmpty()) connection.setRequestProperty("Authorization", "Bearer $token")
            when (val http = connection.responseCode) {
                401 -> "未认证（HTTP 401）"
                200 -> {
                    val body = connection.inputStream.bufferedReader().use { it.readText() }
                    if (JSONObject(body).opt("ok") == true) "已连接（HTTP 200）" else "响应异常（HTTP 200）"
                }
                else -> "响应异常（HTTP $http）"
            }
        } catch (_: SSLException) {
            "TLS 校验失败，请检查 Hub 证书和地址"
        } catch (_: SocketTimeoutException) {
            "连接超时"
        } catch (_: IOException) {
            "Hub 不可达，请检查网络"
        } catch (_: JSONException) {
            "响应异常（HTTP 200）"
        } finally {
            connection.disconnect()
        }
    }
}
