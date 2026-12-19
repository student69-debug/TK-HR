# แจ้งทีม Student Life: นักศึกษาฝึกประสบการณ์สมัครเองด้วย "รหัสสมัคร" (19 ธ.ค. 2569)

เจ้าของงาน (ผู้ดูแล TK HR) ขอให้นักศึกษาสมัครบัญชีเองได้ เพราะบางข้อมูลนักศึกษาต้องกรอกเอง โดยใช้ **รหัสสมัคร** ที่งานฝึกประสบการณ์วิชาชีพสร้างให้ (ใช้ตอนสมัครครั้งแรกเท่านั้น)
migration: `TK-HR/db/migrations/20261219160000_hr_intern_join.sql` · ตรวจแล้ว `TK-HR/db/checks/check_hr_intern_join.sql` 6 PASS 0 FAIL (rolled back)

## สิ่งที่แตะของกลาง (ตามคำขอของเจ้าของงาน)
1. **`public.handle_new_user`** — เพิ่ม 1 บรรทัดหลังส่วนที่หาอีเมลใน hr_interns:
   `if v_intern is null and not is_parent and coalesce(new.raw_user_meta_data->>'hr_join','') <> '' then v_intern := private.hr_intern_join(new.email, new.raw_user_meta_data); end if;`
   - ทำงานเฉพาะการสมัครที่ส่ง `hr_join` มา (หน้า `#/join` ของ TK HR) · การสมัครอื่นเหมือนเดิมทุกอย่าง
   - รหัสผิด / หมดอายุ / ปิด / เต็ม → `private.hr_intern_join` raise = การสมัครถูกปฏิเสธทั้งรายการ (ไม่มีบัญชีค้าง)
   - ผลเหมือนการผูกด้วยอีเมลเดิม: role `intern` + ผูก hr_interns ไม่เข้าคิว pending ไม่แจ้งผู้ดูแล Student Life ไม่เขียน registry_history
   - **ถ้าทีม Student Life สร้าง handle_new_user ใหม่จากไฟล์เก่า บรรทัดนี้จะหาย** — ช่วยคงไว้
2. **anon function ใหม่ 1 ตัว:** `public.hr_intern_join_check(p_code)` ตอบแค่ใช้ได้ / เหตุผล + ชื่อรุ่น ปี ภาคเรียน (ไม่มีข้อมูลบุคคล) · เกิน 200 ครั้งผิดใน 10 นาที ตอบ busy (เจ้าของงานอนุญาตแล้ว) — รายการ anon definer ใน security-check ของ Student Life ต้องเพิ่มตัวนี้

## ของ TK HR เอง (ไม่ใช่ของกลาง)
- ตาราง `hr_intern_codes` (อ่านได้เฉพาะงานฝึกประสบการณ์), `hr_interns.join_pending / join_code_id`, `private.hr_join_tries`
- `hr_intern_code_save`, `hr_intern_confirm` (authenticated, เช็คสิทธิ์ข้างใน) · `hr_intern_check` ไม่ให้ลงเวลาจนกว่าเจ้าหน้าที่ยืนยันการสมัคร
