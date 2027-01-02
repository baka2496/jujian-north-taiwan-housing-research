// 包租代管要找業者才租得到：每個縣市打給誰。名單是人工從官方頁面抄下來的，換了業者就改 data/manual/managed-agencies.json。

export type ManagedAgency = { name: string; phone: string; note?: string };
export type ManagedCity = { agencies: ManagedAgency[]; /** 住都中心委託的第 5 期業者；新竹市、新竹縣的直接放在 agencies */ central?: ManagedAgency[]; note: string; checkedAt: string; source: { name: string; url: string } };

/** 要交哪些文件，照這份申請書第八部分 */
export const MANAGED_FORM = { name: '民眾承租住宅申請書（2026/1/1 版）', url: 'https://leasing-and-management.udd.gov.taipei/attachments/A05-社會住宅包租代管計畫民眾承租住宅申請書(修1150101).pdf' };

/** 住都中心委託的業者名單出處 */
export const CENTRAL_AGENCIES = { name: '住都中心', url: 'https://www.hurc.org.tw/hurc/docDetail?uid=296&pid=257&doc_id=1779' };
