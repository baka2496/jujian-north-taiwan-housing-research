# 居鑑

**看房前先查價格** 打開就是地圖，價格標在位置上

### [打開網站](https://jujian-north-taiwan.baka9881.workers.dev)

![電腦版 地圖上標著每個建案的估計總價](docs/preview-home.jpg)

## 可以做什麼

| | |
| --- | --- |
| **買** | 填預算、坪數和通勤時間，看哪些還在賣的新建案買得起 |
| **社會住宅** | 正在收件的房子、月租和截止日，還能先看自己能不能申請 |
| **包租代管** | 各縣市該打給誰、要準備什麼，臺北市直接列出空房 |
| **記住的** | 把喜歡的建案放在一起比，記下看屋時的開價 |

點開一個建案，可以看到過去的成交價、業務開價貴不貴、比以前便宜多少、附近生活機能，以及每月還要付多少。也能查各區房價和租金行情。

![手機版的買、社會住宅和包租代管](docs/preview-phone.jpg)

## 資料範圍

臺北、新北、桃園、新竹市、新竹縣，共收錄 3,412 個新建案，其中 2,847 個有成交紀錄。建案資料截至 2026-12-25。

每月 3、13、23 日自動更新。資料來自內政部實價登錄與預售屋備查、國土測繪中心、各縣市政府、國家住都中心和 OpenStreetMap。

## 看之前要知道

- 「還在賣」是看最近半年有沒有人簽約，或一年內剛備查，不是即時庫存。完工後的餘屋只能寫可能還有
- 價格用過去的成交估算，不是開價
- 查不到就寫未確認或尚未查核，不會當作沒問題
- 房屋品質目前只查核 42 案
- 部分建案只有概略位置，會標出大約誤差
- 只供參考，簽約前仍要自己看屋，並找專業人士確認

## 開發

需要 Node.js 22.13 以上。

```bash
npm install
npm run dev
```

使用 Next.js、TypeScript 和 Cloudflare Workers，地圖用 Google Maps，不能用時自動換成 OpenStreetMap。

資料更新、計算方式和設定寫在[維護手冊](docs/maintenance.md)。

---

**English** JuJian is a map of new housing projects in Northern Taiwan. It estimates prices from official transaction records and also covers rents, social housing and government-supported rentals.
