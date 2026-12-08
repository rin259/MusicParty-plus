# MusicParty 安卓版

## 下載哪個

正式版走 Release 的 `android-v<版本>` 標籤，檔名結尾是 `-latest`。

```
https://github.com/rin259/MusicParty-plus/releases/latest
```

`-debug` 結尾的是另一把簽名，只給開發自用。**兩者不能互相覆蓋，換通道要先卸載**。

## 安裝

1. 下載 `.apk`
2. 系統提示「未知來源」時，在設定裡允許該來源
3. 首次開啟填伺服器地址；內網可用 `http://192.168.x.x:端口`

## 版本與簽名

| 項目 | 值 |
|---|---|
| 包名 | `site.ajdgsu.musicparty` |
| 簽名 | 長期金鑰 `CN=MusicParty`，有效 30 年 |
| 證書 SHA-256 | `b463fcbbb36182ef72cab0f8ed704e9fadf7608b465a00f8a612797ff4dcd6e7` |

金鑰本體在同機 `/root/backups/android-signing/`（`musicparty.jks` 與 `storepass.txt`），**請另外複製一份到別的機器**。**遺失就無法再升級，只能換包名重發**。

## 已測過

320 / 390 / 768 / 1440 四種寬度，含注入狀態列與手勢條安全區：無橫向溢出、底欄不壓內容、彈窗全在視窗內。
