# คำขอถึงทีม Student Life: บัญชีประเภท "นักศึกษาฝึกสอน" (role intern)

จาก: ทีม TK HR (กลุ่มบริหารงานบุคคล) · 14 ธ.ค. 2026 · ตามข้อตกลงฐานข้อมูลร่วม ข้อ "ของที่ใช้ร่วม ห้ามแก้ ให้ส่งคำขอ"

## ต้องการอะไร
TK HR จะมีระบบฝึกประสบการณ์วิชาชีพครู นักศึกษาฝึกสอนต้องมีบัญชีของตัวเองเพื่อเข้า TK HR (ลงเวลา ส่งบันทึกรายสัปดาห์) โดย **ฝ่ายบุคคลเป็นคนสร้างบัญชีให้** — ไม่สมัครเองผ่านหน้า Student Life
ปัญหา: บัญชีใหม่ทุกบัญชีผ่าน `handle_new_user` → role `pending` → เข้าคิวอนุมัติครูของ Student Life + แจ้งเตือนผู้ดูแล "มีครูสมัครใช้งานใหม่" และเสี่ยงถูกกดอนุมัติเป็นครู (เห็นข้อมูลนักเรียน)

## ขอให้ทีม Student Life ทำ (4 ข้อ)
1. **`profiles_role_check`** เพิ่ม `'intern'` (และชื่อไทยใน role_th: "นักศึกษาฝึกประสบการณ์ (TK HR)")
2. **`handle_new_user`** เพิ่มทางแยกก่อน insert ปกติ (แบบเดียวกับจอทีวี):
   ```sql
   if coalesce(new.raw_app_meta_data->>'hr_intern', '') = 'true' then
     insert into public.profiles (id, name, email, role)
     values (new.id, coalesce(nullif(new.raw_user_meta_data->>'name',''), split_part(new.email,'@',1)), new.email, 'intern');
     return new;
   end if;
   ```
   `raw_app_meta_data` ตั้งได้เฉพาะ service role (edge function ของ TK HR ที่เช็กว่าผู้เรียกเป็นเจ้าหน้าที่ฝ่ายบุคคล) ผู้ใช้ทั่วไปตั้งเองไม่ได้ → ไม่มีใครสมัครเป็น intern เองได้
   role intern ไม่ใช่ pending → `profile_push` ไม่ส่งแจ้งเตือน และไม่เข้าคิว (ไม่ต้องแก้ profile_push)
3. **หน้าเว็บ Student Life:** เมื่อ role = intern เปิด Student Life แล้วแสดงหน้า "บัญชีนี้ใช้กับเว็บ TK HR" + ลิงก์ https://student69-debug.github.io/TK-HR/ (แทนหน้า pending / ไม่มีสิทธิ์) · ทะเบียนครู: ไม่ต้องแสดง หรือแสดงในกลุ่ม "อื่น ๆ" พร้อมป้าย และไม่มีปุ่มเปลี่ยนเป็นครู (ถ้าทำได้)
4. **ตรวจความปลอดภัย:** เพิ่ม intern ในลูป section 5 (0 แถวทุกตาราง staff) — `private.is_staff()` ไม่รวม intern อยู่แล้ว จึงไม่ต้องแก้ is_staff / RLS ใด ๆ

## สิ่งที่ TK HR จะไม่ทำ
ไม่แตะ profiles / handle_new_user / is_staff เอง · ตาราง / ฟังก์ชัน / edge function ของเราขึ้นต้น `hr_` / `hr-` · แจ้งเตือนใช้ tag `hr-intern-*` ไม่มีชื่อคน · ไม่เขียน registry_history

## ถ้าตอบรับ
แจ้งกลับเมื่อติดตั้งแล้ว (ชื่อ migration) TK HR จะทดสอบด้วยบัญชีทดลอง 1 บัญชีในทรานแซกชันที่ย้อนกลับ แล้วลบทิ้ง
