plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android { namespace = "com.nexo.smsgateway"; compileSdk = 35
    defaultConfig { applicationId = "com.nexo.smsgateway"; minSdk = 23; targetSdk = 35; versionCode = 2; versionName = "0.2.0" }
}

kotlin { jvmToolchain(17) }
