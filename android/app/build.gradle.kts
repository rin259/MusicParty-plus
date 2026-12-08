import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    // 与上游 com.thornex.musicparty 分开，两者可同时安装、互不覆盖
    namespace = "site.ajdgsu.musicparty"
    compileSdk = 35
    buildToolsVersion = "35.0.0"

    defaultConfig {
        // 顾客自架的独立客户端
        applicationId = "site.ajdgsu.musicparty"
        minSdk = 26
        targetSdk = 35
        versionCode = (project.findProperty("versionCode") as String?)?.toInt() ?: 1
        versionName = (project.findProperty("versionName") as String?) ?: "1.0.0"

        // 预置的默认服务器，用户仍可在 App 内改成任意地址
        buildConfigField("String", "DEFAULT_SERVER", "\"https://ajdgsu.site:50820\"")
    }

    testOptions {
        unitTests.isIncludeAndroidResources = true
    }

    buildFeatures {
        buildConfig = true
        viewBinding = true
    }

    // 有正式密钥就用它，否则回落到 debug 密钥，产物始终可安装
    val storePath = (project.findProperty("MP_STORE_FILE") as String?)
        ?: System.getenv("MP_STORE_FILE")
    signingConfigs {
        if (storePath != null) {
            create("release") {
                storeFile = file(storePath)
                storePassword = (project.findProperty("MP_STORE_PASSWORD") as String?) ?: System.getenv("MP_STORE_PASSWORD")
                keyAlias = (project.findProperty("MP_KEY_ALIAS") as String?) ?: System.getenv("MP_KEY_ALIAS")
                keyPassword = (project.findProperty("MP_KEY_PASSWORD") as String?) ?: System.getenv("MP_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            signingConfig = if (storePath != null) {
                signingConfigs.getByName("release")
            } else {
                signingConfigs.getByName("debug")
            }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(JvmTarget.JVM_17)
    }
}

apply(plugin = "app.cash.paparazzi")

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.constraintlayout:constraintlayout:2.1.4")
    implementation("androidx.recyclerview:recyclerview:1.3.2")
    implementation("androidx.swiperefreshlayout:swiperefreshlayout:1.1.0")
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("androidx.media:media:1.7.0")
    implementation("com.google.android.material:material:1.12.0")

    testImplementation("app.cash.paparazzi:paparazzi:1.3.5")
    testImplementation("org.robolectric:robolectric:4.14.1")
    testImplementation("androidx.test:core:1.6.1")
    testImplementation("androidx.test.ext:junit:1.2.1")
}
