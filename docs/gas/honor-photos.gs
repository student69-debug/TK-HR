// TK HR · รูปยกย่องเชิดชูเกียรติ (ทำเนียบคนเก่ง): รับรูปที่ครูกลุ่มงานลากมาวาง แล้วเก็บในโฟลเดอร์ Google Drive ของเจ้าของสคริปต์
// หน้าเว็บย่อรูปเป็น JPEG จัตุรัสก่อนส่ง · สคริปต์ตรวจรหัสลับทุกครั้ง · รูปใหม่ของรายการเดิมย้ายรูปเก่าในโฟลเดอร์นี้ไปถังขยะ
const SECRET = '__SECRET__';                    // รหัสลับ (หน้าเว็บใส่ให้ตอนคัดลอกโค้ด)
const ROOT = 'TK HR ยกย่องเชิดชูเกียรติ';        // ชื่อโฟลเดอร์ใน Drive (สร้างให้เองถ้ายังไม่มี)
const MAX = 3 * 1024 * 1024;                    // รูปละไม่เกิน 3 MB

function doPost(e) {
  try {
    const d = JSON.parse(e.postData.contents);
    if (d.secret !== SECRET) return out({ ok: false, error: 'รหัสลับไม่ตรงกัน' });
    if (!d.data || String(d.data).indexOf('/9j/') !== 0) return out({ ok: false, error: 'ต้องเป็นรูป JPEG' });
    if (String(d.data).length * 0.75 > MAX) return out({ ok: false, error: 'รูปใหญ่เกิน 3 MB' });
    const name = String(d.name || 'photo').replace(/[^\w.-]/g, '').slice(0, 80) || 'photo';
    const folder = root();
    const file = folder.createFile(Utilities.newBlob(Utilities.base64Decode(d.data), 'image/jpeg', name + '.jpg'));
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);   // การ์ดทำเนียบคนเก่งเปิดรูปด้วยลิงก์
    if (d.old && /^[\w-]{10,}$/.test(d.old)) {
      try { const f = DriveApp.getFileById(d.old); if (f.getParents().hasNext() && f.getParents().next().getId() === folder.getId()) f.setTrashed(true); } catch (err) { /* รูปเก่าไม่อยู่ในโฟลเดอร์นี้ ไม่แตะ */ }
    }
    return out({ ok: true, id: file.getId() });
  } catch (err) {
    return out({ ok: false, error: String(err) });
  }
}
function root() { const it = DriveApp.getFoldersByName(ROOT); return it.hasNext() ? it.next() : DriveApp.createFolder(ROOT); }
function out(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
