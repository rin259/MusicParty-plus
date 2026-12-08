# MusicParty 安卓客户端

原生 Compose 界面 + 网页播放器。选房、搜索、点歌、队列与播放控制都在原生界面完成；音频仍由隐藏在底层的网页播放，这样锁屏控制与曲库解析不用重写。

## 结构

```
App                      进程级状态（当前服务器、在线判断）
MainActivity             启动页：验一次可达，通就进房间列表
ConnectActivity          连接页：地址、最近、局域网扫描、主题
HomeActivity             房间列表
RoomActivity             房间页（底层挂 WebView 放音频）+ 搜索页
data/Api                 REST：搜索、房间、密码校验
data/RoomClient          STOMP：收状态与队列、发指令
data/RoomRepo            房间会话，界面只跟它打交道
ui/**                    Compose 界面，只读状态、只调 ViewModel
ui/theme                 主题（Material You + 4 套固定配色 + 深浅）
```

## 界面约定

- 只用 Material 3 原生组件与语义化令牌，界面里不写硬编码色值。
- 只保留一个主色用于核心操作，层次靠原生表面色阶、轮廓线与分隔。
- 单屏信息密度低，四周留白，行高宽松。
- 加载、空状态、禁用、失败（队列里的红色行）都有对应表现。

## 主题

设置里可切：跟随壁纸（Material You，Android 12+）、炭火、深海、苔原、纸墨；深浅可单独覆盖系统。选择存进 SharedPreferences，启动时套到 XML 主题与 Compose 双方。

## 构建

JDK 17 + Android SDK（platform 35、build-tools 35）。

```bash
cd android
./gradlew assembleDebug
./gradlew recordPaparazziDebug    # 生成界面截图
```

## 发布

`Build Android APK` 按通道出包并挂 Release（`android-debug` / `android-beta` / `android-v<版本>`）。没配正式密钥时 release 会回落 debug 签名；beta 与 latest 每次临时生成密钥，两者不能互相覆盖升级，要长期升级需在仓库 secrets 放 `MP_STORE_FILE_BASE64` 等四项。

## 验证

没有 KVM 的机器跑不动模拟器，改用 Paparazzi 在 JVM 渲染各页（连接、房间、搜索、启动、错误），`ActivityLaunchTest` 用 Robolectric 真起 Activity 抓开场崩溃。

## 已知取舍

- 进度条只显示服务端给的播放位置，不随音频实时走动（避免与网页的进度各算一套）。
- 局域网扫描依赖服务端 mDNS 广播（`_musicparty._tcp`），未广播时为空，手填 IP 即可。
- 必须先能打开网页，原生界面才拿得到登录态：进入房间时会把安装级 token 与房间密码写进网页同款 localStorage。
