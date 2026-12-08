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

## 签名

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

白底 + 橙色方块，右下角斜切一刀，与网页 `public/favicon.svg` 同一个形。自适应图标，另附 Android 13 主题图标单色版。

## 渲染检查

没有 KVM 的机器跑不动模拟器（arm64 映像在 x86 宿主要硬件加速）。改用 Paparazzi 在 JVM 里直接渲染：

```bash
./gradlew recordPaparazziDebug     # 生成/更新截图到 app/src/test/snapshots/images/
./gradlew verifyPaparazziDebug     # 与上次截图比对
```

快照覆盖连接页各状态、启动页、错误页与图标。改了布局跑一次就能看见效果，不必等模拟器。
