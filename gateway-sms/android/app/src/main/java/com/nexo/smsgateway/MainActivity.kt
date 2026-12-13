package com.nexo.smsgateway

import android.Manifest
import android.app.Activity
import android.content.pm.PackageManager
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

        urlInput = EditText(this).apply { hint = "URL da API (https://sms.exemplo.com)"; setText(prefs.getString("url", "http://10.0.2.2:8787")) }
        tokenInput = EditText(this).apply { hint = "Token do Android"; setText(prefs.getString("token", "")); inputType = 0x81 }
        deviceInput = EditText(this).apply { hint = "Identificador do aparelho"; setText(prefs.getString("device", UUID.randomUUID().toString().take(12))) }
        status = TextView(this).apply { text = "Parado"; setPadding(0, 24, 0, 24) }
        val save = Button(this).apply { text = "Salvar e iniciar gateway"; setOnClickListener { saveAndStart() } }
        val stop = Button(this).apply { text = "Parar"; setOnClickListener { running = false; status.text = "Parado" } }

        val layout = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(32, 32, 32, 32) }
        layout.addView(TextView(this).apply { text = "Nexo SMS Gateway\nO SMS sai pelo chip deste aparelho."; textSize = 20f })
        listOf(urlInput, tokenInput, deviceInput, save, stop, status).forEach { layout.addView(it, ViewGroup.LayoutParams(-1, ViewGroup.LayoutParams.WRAP_CONTENT)) }
        setContentView(layout)
    }

    private fun saveAndStart() {
        val url = urlInput.text.toString().trim().trimEnd('/')
        val token = tokenInput.text.toString().trim()
        val device = deviceInput.text.toString().trim()
        if (url.isBlank() || token.isBlank() || device.isBlank()) { status.text = "Preencha URL, token e aparelho"; return }
        prefs.edit().putString("url", url).putString("token", token).putString("device", device).apply()
        running = true
        status.text = "Consultando fila..."
        handler.removeCallbacks(poll)
        handler.post(poll)
    }

    private fun fetchAndSend() {
        try {
            val base = prefs.getString("url", "") ?: ""
            val token = prefs.getString("token", "") ?: ""
            val device = prefs.getString("device", "android") ?: "android"
            val connection = (URL("$base/api/v1/device/next?deviceId=$device").openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"; connectTimeout = 10000; readTimeout = 15000
                setRequestProperty("X-Device-Token", token)
            }
            if (connection.responseCode == 204) { connection.disconnect(); scheduleNext(); return }
            if (connection.responseCode != 200) throw IllegalStateException("API HTTP ${connection.responseCode}")
            val message = JSONObject(connection.inputStream.bufferedReader().use(BufferedReader::readText))
            connection.disconnect()
            val id = message.getString("id")
            val to = message.getString("to")
            val text = message.getString("text")
            SmsManager.getDefault().sendMultipartTextMessage(to, null, SmsManager.getDefault().divideMessage(text), null, null)
            sendStatus(id, "sent", null)
            postStatus("SMS enviado para $to")
        } catch (error: Exception) {
            postStatus("Erro: ${error.message ?: "falha"}")
        } finally { scheduleNext() }
    }

    private fun sendStatus(id: String, state: String, error: String?) {
        try {
            val base = prefs.getString("url", "") ?: return
            val token = prefs.getString("token", "") ?: return
            val body = JSONObject().put("status", state).apply { if (error != null) put("error", error) }.toString()
            val connection = (URL("$base/api/v1/device/messages/$id/status").openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"; doOutput = true; connectTimeout = 10000; readTimeout = 10000
                setRequestProperty("Content-Type", "application/json"); setRequestProperty("X-Device-Token", token)
            }
            connection.outputStream.use { it.write(body.toByteArray()) }
            connection.inputStream.close(); connection.disconnect()
        } catch (_: Exception) { }
    }

    private fun scheduleNext() { if (running) handler.postDelayed(poll, 5000) }
    private fun postStatus(value: String) { runOnUiThread { status.text = value } }
    override fun onDestroy() { running = false; handler.removeCallbacksAndMessages(null); super.onDestroy() }
}
