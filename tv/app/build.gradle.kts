plugins {
    id("com.android.application")
}

// The site the app opens (the Vercel address), kept in tv/site.txt.
val site = rootProject.file("site.txt").readText().trim().trimEnd('/')

android {
    namespace = "app.donttry.tv"
    compileSdk = 35

    defaultConfig {
        applicationId = "app.donttry.tv"
        minSdk = 24
        targetSdk = 35
        versionCode = 1
        versionName = "1.0"
        buildConfigField("String", "SITE", "\"$site\"")
    }

    buildFeatures {
        buildConfig = true
    }

    // A fixed key so later versions install over earlier ones (personal sideloading only).
    signingConfigs {
        create("sideload") {
            storeFile = rootProject.file("donttry-tv.keystore")
            storePassword = "donttry"
            keyAlias = "donttry"
            keyPassword = "donttry"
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
