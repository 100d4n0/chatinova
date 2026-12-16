package com.nexo.smsgateway

import android.Manifest
import android.app.AlertDialog
import android.app.Activity
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.telephony.SmsManager
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.UUID

class MainActivity : Activity() {
    private val handler = Handler(Looper.getMainLooper())
    private lateinit var urlInput: EditText
    private lateinit var tokenInput: EditText
    private lateinit var deviceInput: EditText
    private lateinit var status: TextView
    private var running = false
    private val prefs by lazy { getSharedPreferences("gateway", MODE_PRIVATE) }

    private val poll = object : Runnable {
        override fun run() {
            if (!running) return
            Thread { fetchAndSend() }.start()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (checkSelfPermission(Manifest.permission.SEND_SMS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.SEND_SMS), 42)
        }

        urlInput = EditText(this).apply { hint = "HTTPS ou HTTP em IP privado da LAN"; setText(prefs.getString("url", "")) }
        tokenInput = EditText(this).apply { hint = "Token do Android"; setText(prefs.getString("token", "")); inputType = 0x81 }
        deviceInput = EditText(this).apply { hint = "Identificador do aparelho"; setText(prefs.getString("device", UUID.randomUUID().toString().take(12))) }
        status = TextView(this).apply { text = "Parado"; setPadding(0, 24, 0, 24) }
        val save = Button(this).apply { text = "Salvar e iniciar gateway"; setOnClickListener { saveAndStart() } }
        val stop = Button(this).apply { text = "Parar"; setOnClickListener { running = false; status.text = "Parado" } }

        val layout = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(32, 32, 32, 32) }
        layout.addView(TextView(this).apply { text = "Nexo SMS Gateway\nO SMS sai pelo chip deste aparelho.\nMantenha o app aberto em primeiro plano."; textSize = 20f })
        listOf(urlInput, tokenInput, deviceInput, save, stop, status).forEach { layout.addView(it, ViewGroup.LayoutParams(-1, ViewGroup.LayoutParams.WRAP_CONTENT)) }
        setContentView(layout)
    }

    private fun saveAndStart(allowInsecureHttp: Boolean = false) {
        val url = urlInput.text.toString().trim().trimEnd('/')
        val token = tokenInput.text.toString().trim()
        val device = deviceInput.text.toString().trim()
        if (url.isBlank() || token.isBlank() || device.isBlank()) { status.text = "Preencha URL, token e aparelho"; return }
        val parsedUrl = Uri.parse(url)
        val privateLanHttp = parsedUrl.scheme == "http" && isPrivateIpv4(parsedUrl.host)
        if ((parsedUrl.scheme != "https" && !privateLanHttp) || parsedUrl.host.isNullOrBlank() || parsedUrl.userInfo != null || parsedUrl.query != null || parsedUrl.fragment != null) {
            status.text = "Use HTTPS ou um IPv4 privado da LAN, sem usuário, senha, query ou fragmento"; return
        }
        if (privateLanHttp && !allowInsecureHttp) {
            AlertDialog.Builder(this)
                .setTitle("Conexão HTTP sem criptografia")
                .setMessage("O token do Android pode ser interceptado por alguém na rede. Continue apenas em uma LAN confiável. Prefira HTTPS.")
                .setNegativeButton("Cancelar", null)
                .setPositiveButton("Entendi, continuar") { _, _ -> saveAndStart(allowInsecureHttp = true) }
                .show()
            return
        }
        if (!token.matches(Regex("^[0-9a-fA-F]{64}$"))) { status.text = "Token inválido: informe o token de 64 caracteres do .env"; return }
        if (!device.matches(Regex("^[A-Za-z0-9._-]{1,80}$"))) { status.text = "Identificador: use até 80 letras, números, ponto, hífen ou sublinhado"; return }
        if (checkSelfPermission(Manifest.permission.SEND_SMS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.SEND_SMS), 42)
            status.text = "Autorize o envio de SMS e toque em iniciar novamente"; return
        }
        prefs.edit().putString("url", url).putString("token", token).putString("device", device).apply()
        running = true
        status.text = "Consultando fila..."
        handler.removeCallbacks(poll)
        handler.post(poll)
    }

    private fun isPrivateIpv4(host: String?): Boolean {
        if (host == null) return false
        val octets = host.split(".").map { it.toIntOrNull() ?: -1 }
        if (octets.size != 4 || octets.any { it !in 0..255 }) return false
        val first = octets[0]
        val second = octets[1]
        return first == 10 || (first == 172 && second in 16..31) || (first == 192 && second == 168)
    }

    private fun fetchAndSend() {
        var messageId: String? = null
        var claimToken: String? = null
        try {
            val base = prefs.getString("url", "") ?: ""
            val token = prefs.getString("token", "") ?: ""
            val device = prefs.getString("device", "android") ?: "android"
            val encodedDevice = URLEncoder.encode(device, "UTF-8")
            val connection = (URL("$base/api/v1/device/next?deviceId=$encodedDevice").openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"; connectTimeout = 10000; readTimeout = 15000
                setRequestProperty("X-Device-Token", token)
            }
            val responseCode = connection.responseCode
            if (responseCode == 204) { connection.disconnect(); return }
            if (responseCode != 200) { connection.disconnect(); throw IllegalStateException("API HTTP $responseCode") }
            val message = JSONObject(connection.inputStream.bufferedReader().use(BufferedReader::readText))
            connection.disconnect()
            val id = message.getString("id")
            messageId = id
            val claim = message.getString("claimToken")
            claimToken = claim
            val to = message.getString("to")
            val text = message.getString("text")
            SmsManager.getDefault().sendMultipartTextMessage(to, null, SmsManager.getDefault().divideMessage(text), null, null)
            if (sendStatus(id, "sent", null, claim)) {
                postStatus("SMS enviado para $to; confirmação registrada")
            } else {
                postStatus("SMS enviado para $to, mas a confirmação não foi registrada. Pode ocorrer reenvio.")
            }
        } catch (error: Exception) {
            val id = messageId
            val claim = claimToken
            val recorded = if (id != null && claim != null) sendStatus(id, "failed", error.message, claim) else false
            val detail = error.message ?: "falha"
            postStatus(if (id != null && !recorded) "Erro no SMS: $detail. O servidor não confirmou a falha; pode reenviar." else "Erro no SMS: $detail")
        } finally { scheduleNext() }
    }

    private fun sendStatus(id: String, state: String, error: String?, claimToken: String): Boolean {
        val base = prefs.getString("url", "") ?: return false
        val token = prefs.getString("token", "") ?: return false
        val body = JSONObject().put("status", state).put("claimToken", claimToken)
            .apply { if (error != null) put("error", error) }.toString()
        val connection = try {
            (URL("$base/api/v1/device/messages/$id/status").openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"; doOutput = true; connectTimeout = 10000; readTimeout = 10000
                setRequestProperty("Content-Type", "application/json"); setRequestProperty("X-Device-Token", token)
            }
        } catch (_: Exception) {
            return false
        }
        return try {
            connection.outputStream.use { it.write(body.toByteArray()) }
            val responseCode = connection.responseCode
            if (responseCode in 200..299) connection.inputStream.use { it.readBytes() }
            else connection.errorStream?.close()
            responseCode in 200..299
        } catch (_: Exception) {
            false
        } finally {
            connection.disconnect()
        }
    }

    private fun scheduleNext() { if (running) handler.postDelayed(poll, 5000) }
    private fun postStatus(value: String) { runOnUiThread { status.text = value } }
    override fun onDestroy() { running = false; handler.removeCallbacksAndMessages(null); super.onDestroy() }
}
