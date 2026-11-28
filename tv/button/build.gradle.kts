plugins {
    id("com.android.application")
}

// The Yggdrasil button: a tiny separate app, installed from inside Yggdrasil (see MainActivity), so Android lets
// it be switched on as an accessibility service.
android {
    namespace = "app.yggdrasil.tv.button"
    compileSdk = 35

    defaultConfig {
        applicationId = "app.yggdrasil.tv.button"
        minSdk = 24
        targetSdk = 35
        versionCode = 1
        versionName = "1.0"
    }

    signingConfigs {
        create("sideload") {
            storeFile = rootProject.file("yggdrasil-tv.keystore")
            storePassword = "yggdrasil"
            keyAlias = "yggdrasil"
            keyPassword = "yggdrasil"
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("sideload")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}
