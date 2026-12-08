# MusicParty 安卓客户端

把自架的 MusicParty 包成 App。**App 本身不含音乐**，只是一个浏览器 + 能持续播放的播放外壳。

## 做与不做

| 做 | 不做 |
|---|---|
| 任意地址（域名 / IP / 端口），可改 | 不带播放器逻辑，全部由网页负责 |
| 退后台、锁屏继续放（前景服务保活） | 不需要网页改版 |
| 锁屏与通知栏控制、耳机按键 | 不出 Play 商店，直接发 APK |
| 划掉最近任务真正停播 | |

界面只有两层：启动页（有地址就直进）与网页。地址不对时留在原地给重试与换服务器。

## 构建

需要 JDK 17 与 Android SDK（platform 35、build-tools 35）。

```bash
cd android
./gradlew assembleDebug          # 产物 app/build/outputs/apk/debug/
./gradlew assembleRelease        # 需要签名配置才会出正式包
```

`local.properties` 里写 `sdk.dir=<你的 SDK 路径>`，或设 `ANDROID_HOME`。

## 发布通道

`Build Android APK` 按通道出包，产物挂在对应 Release 上：

| 通道 | 产物 | 用途 |
|---|---|---|
| `debug` | `app-debug.apk` | 自己试装，Release 标签 `android-debug` |
| `beta` | `app-release.apk` | 给人试用，Release 标签 `android-beta`，标记预发布 |
| `latest` | `app-release.apk` | 稳定版，Release 标签 `android-v<版本>` |

推 `android-v1.0.1` 这种标签会自动走 `latest`。

## 签名（重要）

**没有配置正式密钥时，beta 与 latest 每次构建都会临时生成一把新密钥。**
所以这两个通道装出来的 APK 彼此不能直接覆盖升级（会提示签名不一致），换通道要先卸载。debug 通道不受影响，但它用机器相关的 debug 密钥，同样不适合分发。

要长期可升级，在仓库 secrets 放这四项即可，workflow 会自动认：

```
MP_STORE_FILE_BASE64   # keystore 的 base64
MP_STORE_PASSWORD
MP_KEY_ALIAS
MP_KEY_PASSWORD
```

生成方式：

```bash
keytool -genkeypair -v -keystore mp.jks -storepass <口令> -keypass <口令> \
  -alias mp -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=MusicParty"
base64 -w0 mp.jks     # 填进 MP_STORE_FILE_BASE64
```

## 本地签名


`app/build.gradle.kts` 没有写死密钥。正式发布时在 `~/.gradle/gradle.properties` 放 `MP_STORE_FILE`、`MP_STORE_PASSWORD`、`MP_KEY_ALIAS`、`MP_KEY_PASSWORD`，再在 release 里接上 `signingConfig`。没有配置时用 debug 签名，一样能装。

## 结构

```
app/src/main/java/site/ajdgsu/musicparty/
  App.kt                 进程级单例（当前地址、在线判断）
  MainActivity.kt        壳：启动页 + WebView + 错误页
  ConnectActivity.kt     连接页（校验、最近使用、局域网扫描）
  ServerStore.kt         地址存储（当前 / 待确认 / 最近 5 条）
  UrlNormalizer.kt       地址规整：补协议、内网自动 http、去尾斜杠
  LanScanner.kt          NsdManager 发现 _musicparty._tcp
  MediaPlaybackService.kt 前台服务，保活
  MediaSessionManager.kt  媒体通知与锁屏控制
  MusicBridge.kt         划掉任务时释放 WebView
```

## 与网页的桥接

网页里两处配合（`music-party-web/src/composables/useAudio.js`）：

- `window.AndroidBridge.updateMedia(json)`：把曲名、封面、进度推给原生通知。缺了它只是没有锁屏控制，播放不受影响。
- `window.MusicPartyControl.{togglePause,next}`：通知栏按钮叫回网页。

## 局域网扫描

列出同一网络内以 `_musicparty._tcp` 广播的主机。服务端目前不自动广播，所以扫描多半为空，手动输入 `http://192.168.x.x:端口` 即可；要让它有结果，需要在服务端另加 mDNS 发布。

## 图标

橙色方块，右下角斜切一刀，与网页 `public/favicon.svg` 同一个形，居中留白。自适应图标，另附 Android 13 主题图标单色版。

## 渲染检查

没有 KVM 的机器跑不动模拟器（arm64 映像在 x86 宿主要硬件加速）。改用 Paparazzi 在 JVM 里直接渲染：

```bash
./gradlew recordPaparazziDebug     # 生成/更新截图到 app/src/test/snapshots/images/
./gradlew verifyPaparazziDebug     # 与上次截图比对
```

快照覆盖连接页各状态、启动页、错误页与图标。改了布局跑一次就能看见效果，不必等模拟器。


`app/build.gradle.kts` 没有写死密钥。正式发布时在 `~/.gradle/gradle.properties` 放 `MP_STORE_FILE`、`MP_STORE_PASSWORD`、`MP_KEY_ALIAS`、`MP_KEY_PASSWORD`，再在 release 里接上 `signingConfig`。没有配置时用 debug 签名，一样能装。

## 结构

```
app/src/main/java/site/ajdgsu/musicparty/
  App.kt                 进程级单例（当前地址、在线判断）
  MainActivity.kt        壳：启动页 + WebView + 错误页
  ConnectActivity.kt     连接页（校验、最近使用、局域网扫描）
  ServerStore.kt         地址存储（当前 / 待确认 / 最近 5 条）
  UrlNormalizer.kt       地址规整：补协议、内网自动 http、去尾斜杠
  LanScanner.kt          NsdManager 发现 _musicparty._tcp
  MediaPlaybackService.kt 前台服务，保活
  MediaSessionManager.kt  媒体通知与锁屏控制
  MusicBridge.kt         划掉任务时释放 WebView
```

## 与网页的桥接

网页里两处配合（`music-party-web/src/composables/useAudio.js`）：

- `window.AndroidBridge.updateMedia(json)`：把曲名、封面、进度推给原生通知。缺了它只是没有锁屏控制，播放不受影响。
- `window.MusicPartyControl.{togglePause,next}`：通知栏按钮叫回网页。

## 局域网扫描

列出同一网络内以 `_musicparty._tcp` 广播的主机。服务端目前不自动广播，所以扫描多半为空，手动输入 `http://192.168.x.x:端口` 即可；要让它有结果，需要在服务端另加 mDNS 发布。

## 图标

橙色方块，右下角斜切一刀，与网页 `public/favicon.svg` 同一个形，居中留白。自适应图标，另附 Android 13 主题图标单色版。

## 渲染检查

没有 KVM 的机器跑不动模拟器（arm64 映像在 x86 宿主要硬件加速）。改用 Paparazzi 在 JVM 里直接渲染：

```bash
./gradlew recordPaparazziDebug     # 生成/更新截图到 app/src/test/snapshots/images/
./gradlew verifyPaparazziDebug     # 与上次截图比对
```

快照覆盖连接页各状态、启动页、错误页与图标。改了布局跑一次就能看见效果，不必等模拟器。

## 回归

`ActivityLaunchTest` 用 Robolectric 真的把两个 Activity 起起来。Paparazzi 只做 inflate，跑不到 `onCreate`，之前 `webView` 被加进两个父容器导致「有存过地址就开场闪退」就是这类问题，只有真正 create 才抓得到：

```bash
./gradlew testDebugUnitTest        # 18 项：快照比对 + 地址规则 + 启动
```
