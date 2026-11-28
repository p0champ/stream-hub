plugins {
    id("com.android.application")
}

android {
    namespace = "app.yggdrasil.tv"
    compileSdk = 35

    defaultConfig {
        applicationId = "app.yggdrasil.tv"
        minSdk = 24
        targetSdk = 35
        versionCode = 2
        versionName = "2.0"
    }

    // A fixed key so later versions install over earlier ones (personal sideloading only).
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
