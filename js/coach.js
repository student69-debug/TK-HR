/* TK HR — โปรแกรมคิดคะแนน การเตรียมความพร้อมและพัฒนาอย่างเข้ม ตำแหน่งครูผู้ช่วย (2 Jan 2027; design docs/specs/2027-01-02-coaching-eval-design.md).
   The recruit job types what each committee member (1–3) marked on paper for round 1–4 of one assistant teacher.
   Criteria are chosen once per assistant teacher on the coaching record (data.crit):
   · new = ว 19/2568: tick items; rounds 1–2 = ด้านวิชาชีพ ≥ 9 of 15, ด้านคุณลักษณะส่วนบุคคล ≥ 7 of 11;
     rounds 3–4 = วิชาชีพ ≥ 11 of 15, ด้านสังคม 3 of 3, คุณลักษณะ ≥ 11 of 16 (+ การพัฒนาตนเอง). A round passes when every member passes every domain.
   · old = ว 19/2561 + ว 26/2561: level 4–1 per sub-item (level 1 needs a reason); topic score = sum × full ÷ (items × 4);
     ด้านการปฏิบัติตน 40, ด้านการปฏิบัติงาน 60; the members are averaged per side; pass rounds 1–2 ≥ 24 / 36, rounds 3–4 ≥ 28 / 42.
   The database computes and stores the result (private.hr_coach_calc); this page mirrors it for the live preview. Every value goes through esc(). */
(function () {
  const { esc, icon, toast } = UI;
  const BKK = { timeZone: 'Asia/Bangkok' };
  const today = () => new Intl.DateTimeFormat('en-CA', BKK).format(new Date());
  const thDate = (d) => (d ? new Intl.DateTimeFormat('th-TH', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(d + 'T00:00:00Z')) : '');
  const r2 = (n) => Math.round(n * 100) / 100;
  const fmt = (n) => (n == null ? '—' : r2(n).toLocaleString('th-TH', { maximumFractionDigits: 2 }));

  /* ---------------------------------------------------------------- criteria */
  // เกณฑ์ใหม่ (ว 19/2568): groups → sub-topics → items [key, text]; r34 = only in rounds 3–4; dom = the domain the item counts in
  const NEW = [
    { dom: 'pro', t: 'ด้านวิชาชีพ', sub: [
      { t: '1. การจัดการเรียนรู้', items: [
        ['p1a', 'มีการวิเคราะห์หลักสูตร มาตรฐานการเรียนรู้ และตัวชี้วัด'], ['p1b', 'มีการทำรายวิชาหรือคำอธิบายรายวิชา'], ['p1c', 'มีหน่วยการเรียนรู้ โดยครอบคลุมเนื้อหาของหลักสูตร'],
        ['p2a', 'มีการออกแบบหน่วยการเรียนรู้ให้สอดคล้องกับรายวิชา'], ['p2b', 'มีหน่วยการเรียนรู้สอดคล้องกับผู้เรียนและบริบทของสถานศึกษา'], ['p2c', 'มีผลวิเคราะห์ผู้เรียนเป็นรายบุคคล'],
        ['p3a', 'มีการจัดการเรียนรู้ โดยใช้รูปแบบ เทคนิค และเน้นกระบวนการ active learning'], ['p3b', 'มีการจัดการเรียนรู้ ซึ่งสอดคล้องกับมาตรฐานการเรียนรู้ตัวชี้วัด และจุดประสงค์การเรียนรู้'],
        ['p4', 'มีความสามารถในการเลือกและการใช้สื่อ เทคโนโลยี และแหล่งเรียนรู้ ที่สอดคล้องกับกิจกรรมการเรียนรู้ ให้ผู้เรียนมีทักษะการคิด'],
        ['p5', 'มีการวัดและประเมินผลการเรียนรู้ด้วยวิธีการที่หลากหลาย เหมาะสมและสอดคล้องกับมาตรฐานการเรียนรู้เพื่อให้ผู้เรียนพัฒนาการเรียนรู้อย่างต่อเนื่อง'],
        ['p6', 'มีการจัดบรรยากาศที่ส่งเสริมและพัฒนาผู้เรียน ให้เกิดกระบวนการคิด ทักษะชีวิต ทักษะการทำงาน ทักษะการเรียนรู้และนวัตกรรม ทักษะด้านสารสนเทศ สื่อ และเทคโนโลยี'],
        ['p7', 'มีการจัดการเรียนรู้แบบออนไลน์ หรือการประยุกต์ใช้สื่อดิจิทัลเพื่อส่งเสริมการเรียนรู้']] },
      { t: '2. การส่งเสริมและสนับสนุนการจัดการเรียนรู้', items: [
        ['s1', 'มีการจัดทำข้อมูลสารสนเทศของผู้เรียนและรายวิชา เพื่อใช้ในการส่งเสริมสนับสนุนการเรียนรู้และพัฒนาคุณภาพผู้เรียน'],
        ['s2', 'มีการดำเนินการตามระบบดูแลช่วยเหลือผู้เรียน โดยใช้ข้อมูลสารสนเทศเกี่ยวกับผู้เรียนรายบุคคลและประสานความร่วมมือกับผู้มีส่วนเกี่ยวข้อง เพื่อพัฒนาและแก้ปัญหาผู้เรียน'],
        ['s3', 'การเรียนรู้ด้านกฎหมาย ระเบียบที่เกี่ยวข้องกับการปฏิบัติงาน เช่น ความรู้ด้านงาน 4 ฝ่าย (วิชาการ งบประมาณ บุคคล และบริหารงานทั่วไป) การจัดซื้อจัดจ้างการเงินและพัสดุ บัญชีการเงินในโรงเรียน การเขียนหนังสือราชการ ความรู้ด้านนโยบาย กฎหมายการศึกษาและที่เกี่ยวข้อง']] }] },
    { dom: 'soc', t: 'ด้านสังคม', r34: 1, sub: [
      { t: '1. การเรียนรู้จากกัลยาณมิตร', items: [['c1', 'การเรียนรู้จากกัลยาณมิตร มีรายงานหรือบันทึกจากการสังเกตการณ์สอน เพื่อนำมาปรับใช้กับการจัดการเรียนการสอนของตนเอง']] },
      { t: '2. การเรียนรู้ร่วมกันเป็นเครือข่ายทางวิชาชีพ', items: [['c2', 'การเรียนรู้ร่วมกันเป็นเครือข่ายทางวิชาชีพ มีหลักฐานการเรียนรู้ร่วมกันทางเครือข่ายทางวิชาชีพ'], ['c3', 'มีการนำมาปรับใช้กับการจัดการเรียนการสอนของตนเอง']] }] },
    { dom: 'per', t: 'ด้านคุณลักษณะส่วนบุคคล', sub: [
      { t: '1. การมีวินัย คุณธรรม จริยธรรม และจรรยาบรรณวิชาชีพ', items: [
        ['k1', 'การมีวินัยในตนเอง ยอมรับและถือปฏิบัติตามกฎ กติกา มารยาท ขนบธรรมเนียมและแบบแผนอันดีงามของสังคม'], ['k2', 'การตรงต่อเวลา'],
        ['k3', 'การอุทิศเวลาให้แก่ทางราชการและผู้เรียนอย่างต่อเนื่อง'], ['k4', 'การเอาใจใส่ช่วยเหลือผู้เรียน และผู้รับบริการเต็มความสามารถ ตามหลักวิชาชีพ อย่างสม่ำเสมอเท่าเทียมกัน'],
        ['k5', 'การรักษาความสามัคคี มีน้ำใจเอื้อเฟื้อเผื่อแผ่ต่อเพื่อนร่วมงาน'], ['k6', 'ให้การช่วยเหลือ หรือให้ความร่วมมือแก่ส่วนรวมอย่างทุ่มเท และเสียสละจนสำเร็จ เกิดประโยชน์ต่อส่วนรวม และได้รับการยกย่อง'],
        ['k7', 'มีส่วนร่วมอนุรักษ์ วัฒนธรรมไทย และสิ่งแวดล้อม อย่างน้อย 2 กิจกรรม'], ['k8', 'การดำรงชีวิตตามแนวทางหลักปรัชญาของเศรษฐกิจพอเพียง'],
        ['k9', 'มีพฤติกรรมที่แสดงถึงการเป็นผู้ละเว้นอบายมุขและสิ่งเสพติด และมีส่วนร่วมในการรณรงค์และเสริมสร้างผู้อื่นในด้านนี้อย่างต่อเนื่อง'],
        ['k10', 'ประพฤติตนเป็นแบบอย่างที่ดีให้กับผู้เรียน'], ['k11', 'การรักษาชื่อเสียง ปกป้องศักดิ์ศรีแห่งวิชาชีพ จนได้รับการยกย่องเชิดชูเกียรติ อย่างน้อย 1 รายการ']] },
      { t: '2. การพัฒนาตนเอง', r34: 1, items: [
        ['d1', 'เข้ารับการอบรมและพัฒนาทักษะการใช้ภาษาไทย อย่างน้อย 1 หลักสูตร'], ['d2', 'เข้ารับการอบรมและพัฒนาทักษะการใช้ภาษาอังกฤษ อย่างน้อย 1 หลักสูตร'],
        ['d3', 'เข้ารับการอบรมและพัฒนาทักษะการใช้เทคโนโลยีดิจิทัลเพื่อการศึกษา'], ['d4', 'เข้ารับการพัฒนาด้านการวางแผนการเงินและวินัยทางการเงิน'], ['d5', 'เข้ารับพัฒนาการดูแลสุขภาพกายและใจ']] }] },
  ];
  const DOM_T = { pro: 'ด้านวิชาชีพ', soc: 'ด้านสังคม', per: 'ด้านคุณลักษณะส่วนบุคคล' };
  // how many ticks each domain needs: [of, need]
  const RULE = (round) => (round <= 2 ? { pro: [15, 9], per: [11, 7] } : { pro: [15, 11], soc: [3, 3], per: [16, 11] });
  const newItems = (round) => NEW.filter((g) => !g.r34 || round >= 3).flatMap((g) => g.sub.filter((s) => !s.r34 || round >= 3).flatMap((s) => s.items.map(([k]) => [k, g.dom])));

  // เกณฑ์เดิม (ว 19/2561 + ว 26/2561): side a = ด้านการปฏิบัติตน, side b = ด้านการปฏิบัติงาน; topic {k, t, full, items[]}; sub-item key = `${k}.${n}`
  const OLD = {"a":[{"k":"a1","t":"วินัยและการรักษาวินัย","full":6,"items":["การแสดงออกทางอารมณ์ กิริยา ท่าทาง และพูดสื่อสารได้เหมาะสมกับกาลเทศะต่อผู้เรียน","การแสดงออกทางอารมณ์ กิริยาท่าทาง และพูดสื่อสารได้เหมาะสมกับกาลเทศะต่อผู้บังคับบัญชา เพื่อนร่วมงาน ผู้ปกครอง และบุคคลอื่น","การมีเจตคติเชิงบวกกับประเทศชาติ","การปฏิบัติตามกฎ ระเบียบ หลักเกณฑ์ที่เกี่ยวข้องกับความเป็นข้าราชการ","การปฏิบัติตามกฎ ระเบียบ หลักเกณฑ์ที่เกี่ยวข้องกับความเป็นข้าราชการครู","การปฏิบัติตามกฎหมาย"]},{"k":"a2","t":"คุณธรรม จริยธรรม","full":6,"items":["การปฏิบัติตนตามหลักศาสนาที่นับถืออย่างเคร่งครัด","การเข้าร่วม ส่งเสริม สนับสนุนศาสนกิจของศาสนาที่นับถืออย่างสม่ำเสมอ","การเห็นความสำคัญ เข้าร่วม ส่งเสริม สนับสนุน เคารพกิจกรรมที่แสดงถึงจารีตประเพณี วัฒนธรรมท้องถิ่นหรือชุมชน","การเห็นความสำคัญ เข้าร่วม ส่งเสริม สนับสนุน กิจกรรมที่แสดงถึงจารีต ประเพณี วัฒนธรรมของชาติ","การมีจิตบริการ และจิตสาธารณะ","การต่อต้านการกระทำของบุคคลหรือกลุ่มบุคคลที่ส่งผลต่อความมั่นคงของชาติหรือผลกระทบเชิงลบต่อสังคมโดยรวม"]},{"k":"a3","t":"จรรยาบรรณวิชาชีพ","full":6,"items":["การพัฒนาวิชาชีพและบุคลิกภาพอย่างต่อเนื่อง","การมีวิสัยทัศน์ รู้และเข้าใจ สนใจ ติดตามความเปลี่ยนแปลงด้านวิทยาการ เศรษฐกิจ สังคม การเมืองของไทย และนานาชาติในปัจจุบัน","การไม่อาศัยวิชาชีพแสวงหาผลประโยชน์ที่ไม่ถูกต้อง","การมุ่งมั่นต่อการพัฒนาความรู้ความสามารถของผู้เรียน","การให้ความสำคัญต่อการเข้าร่วม ส่งเสริม สนับสนุนกิจกรรมที่เกี่ยวข้องกับวิชาชีพครูอย่างสม่ำเสมอ","รัก เมตตา เอาใจใส่ ช่วยเหลือ ส่งเสริม สนับสนุน ให้บริการผู้เรียนทุกคน ด้วยความเสมอภาค","การประพฤติปฏิบัติตนเป็นที่ยอมรับของผู้เรียน ผู้บริหาร เพื่อนร่วมงาน ผู้ปกครอง และชุมชน","การไม่ปฏิบัติตนที่ส่งผลเชิงลบต่อกายและใจของผู้เรียน","การทำงานกับผู้อื่นได้โดยยึดหลักความสามัคคี เกื้อกูลซึ่งกันและกัน","การใช้ความรู้ความสามารถที่มีอยู่ นำให้เกิดความเปลี่ยนแปลงในทางพัฒนาให้กับผู้เรียน โรงเรียน หรือชุมชนในด้านใดด้านหนึ่ง (ด้านการอนุรักษ์ศิลปวัฒนธรรม ภูมิปัญญา และสิ่งแวดล้อม)","การยึดมั่นในการปกครองระบอบประชาธิปไตยอันมีพระมหากษัตริย์ทรงเป็นประมุข"]},{"k":"a4","t":"การดำรงชีวิตตามหลักปรัชญาของเศรษฐกิจพอเพียง","full":6,"items":["มีความรู้ ความเข้าใจเกี่ยวกับหลักปรัชญาของเศรษฐกิจพอเพียง","มีการนำหลักปรัชญาของเศรษฐกิจพอเพียงไปปรับประยุกต์ใช้กับการจัดการเรียนรู้ในห้องเรียน","มีการนำหลักปรัชญาของเศรษฐกิจพอเพียงไปปรับประยุกต์ใช้กับภารกิจที่ได้รับมอบหมายอื่น","มีการนำหลักปรัชญาของเศรษฐกิจพอเพียงไปปรับประยุกต์ใช้กับการดำรงชีวิตของตนเอง","เป็นแบบอย่างในการนำหลักปรัชญาของเศรษฐกิจพอเพียงไปปรับประยุกต์ใช้กับภารกิจต่าง ๆ หรือการดำรงชีวิตของตน"]},{"k":"a5","t":"จิตวิญญาณความเป็นครู","full":8,"items":["การเข้าสอนตรงเวลาและสอนเต็มเวลา","การตระหนักในความรู้และทักษะที่ถูกต้องรวมถึงสิ่งที่ดี ๆ ให้กับผู้เรียน","การสร้างความเสมอภาคเป็นธรรมกับผู้เรียนทุกคน","การรู้จักให้อภัย ปราศจากอคติ ช่วยเหลือ ส่งเสริม สนับสนุนให้ผู้เรียนประสบความสำเร็จ ตามศักยภาพ ความสนใจ หรือความตั้งใจ","การเป็นที่พึ่งให้กับผู้เรียนได้ตลอดเวลา","การจัดกิจกรรมส่งเสริมการใฝ่รู้ ค้นหา สร้างสรรค์ ถ่ายทอด ปลูกฝังและเป็นแบบอย่างที่ดีของผู้เรียน","การทุ่มเทเสียสละในการจัดการเรียนรู้ให้กับผู้เรียน"]},{"k":"a6","t":"จิตสำนึกความรับผิดชอบในวิชาชีพครู","full":8,"items":["การมีเจตคติเชิงบวกกับวิชาชีพครู","การมุ่งมั่น ทุ่มเทในการสร้างสรรค์นวัตกรรมใหม่ ๆ เพื่อให้เกิดการพัฒนาวิชาชีพและให้สังคมยอมรับ","ประพฤติปฏิบัติตนในการรักษาภาพลักษณ์ในวิชาชีพ","การปกป้อง ป้องกันมิให้ผู้ร่วมวิชาชีพประพฤติปฏิบัติในทางที่จะเกิดภาพลักษณ์เชิงลบต่อวิชาชีพ","การจัดกิจกรรมส่งเสริมการใฝ่รู้ ค้นหาสร้างสรรค์ ถ่ายทอด ปลูกฝังและเป็นแบบอย่างที่ดีของเพื่อนร่วมงานและสังคม"]}],"b":[{"k":"b1","t":"การจัดการเรียนการสอน","full":24,"items":["การนำผลการวิเคราะห์หลักสูตร มาตรฐานการเรียนรู้ และตัวชี้วัด หรือผลการเรียนรู้ มาใช้ในการจัดทำรายวิชาและออกแบบหน่วยการเรียนรู้","การออกแบบการจัดการเรียนรู้โดยเน้นผู้เรียนเป็นสำคัญ เพื่อให้ผู้เรียนมีความรู้ ทักษะ คุณลักษณะประจำวิชา คุณลักษณะอันพึงประสงค์ และสมรรถนะที่สำคัญตามหลักสูตร","การจัดกิจกรรมการเรียนรู้ อำนวยความสะดวกในการเรียนรู้ และส่งเสริมการเรียนรู้ ด้วยวิธีการที่หลากหลาย โดยเน้นผู้เรียนเป็นสำคัญ","การเลือกและใช้สื่อ เทคโนโลยี และแหล่งเรียนรู้ ที่สอดคล้องกับกิจกรรมการเรียนรู้","การวัดและประเมินผลการเรียนรู้ ด้วยวิธีการที่หลากหลาย เหมาะสม และสอดคล้องกับตัวชี้วัดและจุดประสงค์การเรียนรู้","คุณภาพผู้เรียน ได้แก่ 1) ผลสัมฤทธิ์ทางวิชาการของผู้เรียน 2) คุณลักษณะที่พึงประสงค์ของผู้เรียน"]},{"k":"b2","t":"การบริหารจัดการชั้นเรียน","full":12,"items":["การจัดบรรยากาศที่ส่งเสริมการเรียนรู้ กระบวนการคิด ทักษะชีวิต และพัฒนาผู้เรียน","การดำเนินการตามระบบดูแลช่วยเหลือผู้เรียน โดยมีการศึกษาและรวบรวมข้อมูลผู้เรียนรายบุคคล เพื่อแก้ปัญหาและพัฒนาผู้เรียน","การอบรมบ่มนิสัยให้ผู้เรียนมีคุณธรรม จริยธรรม คุณลักษณะอันพึงประสงค์ และค่านิยมที่ดีงาม"]},{"k":"b3","t":"การพัฒนาตนเอง","full":8,"items":["การพัฒนาตนเองเพื่อให้มีความรู้ ความสามารถ ทักษะ ด้วยวิธีการต่าง ๆ อย่างเหมาะสม","การมีส่วนร่วมในชุมชนการเรียนรู้ทางวิชาชีพ"]},{"k":"b4","t":"การทำงานเป็นทีม","full":4,"items":["หลักการทำงานเป็นทีม","การพัฒนาทีมงาน"]},{"k":"b5","t":"งานกิจกรรมตามภารกิจบริหารงานของสถานศึกษา","full":8,"items":["มีความรู้ความเข้าใจภาระงานของสถานศึกษาเกี่ยวกับงานบริหารทั่วไปหรืองานบริหารวิชาการ หรืองานกิจการนักเรียน หรืองานบริหารงบประมาณหรืองานบริหารทรัพยากรบุคคล และมีส่วนร่วมปฏิบัติงานที่ได้รับมอบหมาย ได้อย่างเหมาะสม"]},{"k":"b6","t":"การใช้ภาษาและเทคโนโลยี","full":4,"items":["สามารถใช้ภาษาและเทคโนโลยีในการปฏิบัติงานตามหน้าที่และความรับผิดชอบ"]}]};
  const SIDE_T = { a: 'ด้านการปฏิบัติตน (40 คะแนน)', b: 'ด้านการปฏิบัติงาน (60 คะแนน)' };
  const OLD_NEED = (round) => (round <= 2 ? { a: 24, b: 36 } : { a: 28, b: 42 });
  const oldKeys = () => ['a', 'b'].flatMap((s) => OLD[s].flatMap((tp) => tp.items.map((_, i) => `${tp.k}.${i + 1}`)));

  /* ---------------------------------------------------------------- scoring (mirrors private.hr_coach_calc) */
  function calcNew(round, ticks) {
    const allowed = new Map(newItems(round)), got = new Set((ticks || []).filter((k) => allowed.has(k)));
    const rule = RULE(round), out = { pass: true };
    Object.keys(rule).forEach((d) => {
      const n = [...got].filter((k) => allowed.get(k) === d).length, [of, need] = rule[d];
      out[d] = { n, of, need, pass: n >= need };
      if (n < need) out.pass = false;
    });
    return out;
  }
  function calcOld(round, levels) {
    const lv = levels || {}, topics = {}, need = OLD_NEED(round);
    let a = 0, b = 0, done = 0, all = 0;
    ['a', 'b'].forEach((side) => OLD[side].forEach((tp) => {
      let s = 0, n = 0;
      tp.items.forEach((_, i) => { all++; const v = Number(lv[`${tp.k}.${i + 1}`]); if (v >= 1 && v <= 4) { s += v; n++; done++; } });
      const sc = r2((s * tp.full) / (tp.items.length * 4));
      topics[tp.k] = sc;
      if (side === 'a') a += sc; else b += sc;
    }));
    a = r2(a); b = r2(b);
    return { topics, a, b, total: r2(a + b), need_a: need.a, need_b: need.b, pass: a >= need.a && b >= need.b, complete: done === all, done, all };
  }

  /* ---------------------------------------------------------------- data */
  let evals = [];
  const load = async (fresh) => { evals = (await Store.loadCoach(fresh)) || []; return evals; };
  const of = (recId, round) => evals.filter((e) => e.record_id === recId && (!round || e.round === round)).sort((a, b) => a.member - b.member);
  const has = (recId) => evals.some((e) => e.record_id === recId);
  // one round of one assistant teacher: every member's stored result → round result (null = not all 3 members yet)
  function roundOf(crit, round, list) {
    const n = list.length;
    if (crit === 'old') {
      const avg = (k) => (n ? r2(list.reduce((t, e) => t + Number((e.result || {})[k] || 0), 0) / n) : null);
      const need = OLD_NEED(round), a = avg('a'), b = avg('b');
      return { n, a, b, need, pass: n >= 3 ? a >= need.a && b >= need.b : null };
    }
    const doms = Object.keys(RULE(round));
    const dom = {};
    doms.forEach((d) => { dom[d] = n ? list.every((e) => e.result && e.result[d] && e.result[d].pass) : null; });
    return { n, dom, pass: n >= 3 ? list.every((e) => e.result && e.result.pass) : null };
  }
  // the coaching table column: a round with typed results counts only when all 3 members passed; otherwise the old manual tick
  function passCount(rec) {
    let c = 0;
    for (let r = 1; r <= 4; r++) {
      const list = of(rec.id, r);
      if (list.length) { if (roundOf(rec.data.crit, r, list).pass === true) c++; } else if (rec.data['q' + r] === 'pass') c++;
    }
    return c;
  }

  /* ---------------------------------------------------------------- page */
  const N = () => Records.names;
  const href = (id, r) => `#/r?k=recruit&tab=@coach${id ? '&id=' + encodeURIComponent(id) : ''}${r ? '&r=' + r : ''}`;
  const CRIT_T = { new: 'เกณฑ์ใหม่ (ว 19/2568) · ผ่าน / ไม่ผ่าน', old: 'เกณฑ์เดิม (ว 19/2561 และ ว 26/2561) · กรอกคะแนน' };
  const ruleText = (crit, round) => (crit === 'old'
    ? `ด้านการปฏิบัติตน ≥ ${OLD_NEED(round).a} จาก 40 และด้านการปฏิบัติงาน ≥ ${OLD_NEED(round).b} จาก 60 (เฉลี่ยกรรมการ 3 คน)`
    : Object.entries(RULE(round)).map(([d, [o, nd]]) => `${DOM_T[d]} ≥ ${nd} จาก ${o}`).join(' · ') + ' · กรรมการทุกคนต้องให้ผ่านทุกด้าน');
  const resBadge = (p) => (p == null ? '<span class="badge b-neutral">ยังไม่ครบ</span>' : p ? '<span class="badge b-success">ผ่าน</span>' : '<span class="badge b-danger">ไม่ผ่าน</span>');

  async function page(q) {
    await N().load();
    const recs = (await Store.loadRecords(['coaching'])).filter((x) => x.status !== 'cancelled');
    await load();
    if (Store.coachMissing) return { html: `<div class="notice warn">${icon('triangle-alert', 'i16')}<span>ยังไม่ได้ติดตั้งส่วนฐานข้อมูลของโปรแกรมคิดคะแนน</span></div>` };
    const name = (x) => N().who(x);
    const sorted = recs.slice().sort((a, b) => name(a).localeCompare(name(b), 'th'));
    const rec = recs.find((x) => x.id === q.id) || null;
    const pick = `<div class="card"><div class="card-head"><h3>${icon('user-search', 'i16')} เลือกครูผู้ช่วย</h3></div><div class="card-body">
      ${recs.length ? `<select class="select" id="cc-pick" aria-label="เลือกครูผู้ช่วย"><option value="">— เลือกครูผู้ช่วย —</option>${sorted.map((x) => `<option value="${esc(x.id)}"${rec && rec.id === x.id ? ' selected' : ''}>${esc(name(x))} · ${esc(x.data.crit === 'old' ? 'เกณฑ์เดิม' : x.data.crit === 'new' ? 'เกณฑ์ใหม่' : 'ยังไม่เลือกเกณฑ์')}</option>`).join('')}</select>`
        : `<p class="muted">ยังไม่มีครูผู้ช่วยในทะเบียน · เพิ่มที่แท็บ "ครูผู้ช่วย (พัฒนาอย่างเข้ม)" ก่อน</p>`}</div></div>`;
    if (!rec) return { html: pick, after: bindPick };
    const crit = rec.data.crit, round = [1, 2, 3, 4].includes(Number(q.r)) ? Number(q.r) : 1;
    const mentor = rec.data.mentor_id ? N().pname(N().byId(rec.data.mentor_id)) : rec.data.mentor || '';
    const head = `<div class="card cc-who"><div class="card-body">
      <h3>${esc(name(rec))}</h3>
      <p class="muted">${rec.d1 ? 'บรรจุ ' + esc(thDate(rec.d1)) + ' · ' : ''}${mentor ? 'ครูพี่เลี้ยง ' + esc(mentor) : 'ยังไม่ระบุครูพี่เลี้ยง'}</p>
      ${crit ? `<p><span class="badge b-info">${esc(CRIT_T[crit])}</span></p>` : `<div class="notice warn">${icon('triangle-alert', 'i16')}<span>ยังไม่ได้เลือกเกณฑ์การประเมินของครูผู้ช่วยคนนี้ · กด "แก้ไข" แล้วเลือกเกณฑ์ก่อนกรอกผล</span></div>
        <p><button type="button" class="btn blue" data-action="rec-edit" data-id="${esc(rec.id)}">${icon('pencil')} แก้ไข · เลือกเกณฑ์</button></p>`}
    </div></div>`;
    if (!crit) return { html: pick + head, after: bindPick };
    const chips = `<div class="tabs cc-rounds" role="tablist">${[1, 2, 3, 4].map((r) => { const l = of(rec.id, r), s = roundOf(crit, r, l);
      return `<button type="button" role="tab" aria-selected="${r === round}" data-href="${esc(href(rec.id, r))}" class="${r === round ? 'on' : ''}">ครั้งที่ ${r} <small>${l.length}/3${s.pass == null ? '' : s.pass ? ' · ผ่าน' : ' · ไม่ผ่าน'}</small></button>`; }).join('')}</div>`;
    const list = of(rec.id, round), sum = roundOf(crit, round, list), doms = Object.keys(RULE(round));
    const cell = (e) => {
      if (!e) return '<td colspan="' + (crit === 'old' ? 3 : doms.length + 1) + '" class="muted">ยังไม่ได้กรอก</td>';
      const R = e.result || {};
      if (crit === 'old') return `<td>${fmt(R.a)}</td><td>${fmt(R.b)}</td><td>${resBadge(!!R.pass)}</td>`;
      return doms.map((d) => `<td>${R[d] ? `${resBadge(!!R[d].pass)} <small class="muted">${R[d].n}/${R[d].of}</small>` : '—'}</td>`).join('') + `<td>${resBadge(!!R.pass)}</td>`;
    };
    const rows = [1, 2, 3].map((m) => { const e = list.find((x) => x.member === m);
      return `<tr><td class="nowrap">คนที่ ${m}${m === 1 ? ' (ประธาน)' : ''}</td><td>${e ? `<span class="hr-cellw"><b>${esc(e.member_name)}</b>${e.member_pos ? '<br><small class="muted">' + esc(e.member_pos) + '</small>' : ''}</span>` : '—'}</td>
        <td class="nowrap">${e ? esc(thDate(e.eval_date)) : ''}</td>${cell(e)}
        <td><div class="row-acts"><button type="button" class="btn sm ${e ? 'blue' : 'primary'}" data-action="cc-eval" data-id="${esc(rec.id)}" data-r="${round}" data-m="${m}">${icon(e ? 'pencil' : 'plus')} ${e ? 'แก้ไข' : 'กรอกผล'}</button>
          ${e ? `<button type="button" class="icon-btn" data-action="cc-del" data-eid="${esc(e.id)}" title="ลบผลของกรรมการคนที่ ${m}" aria-label="ลบผลของกรรมการคนที่ ${m}">${icon('trash-2')}</button>` : ''}</div></td></tr>`; }).join('');
    const sumLine = crit === 'old'
      ? `คะแนนเฉลี่ย ด้านการปฏิบัติตน <b>${fmt(sum.a)}</b> / 40 (ต้อง ≥ ${sum.need.a}) · ด้านการปฏิบัติงาน <b>${fmt(sum.b)}</b> / 60 (ต้อง ≥ ${sum.need.b})`
      : doms.map((d) => `${DOM_T[d]} ${resBadge(sum.dom[d] == null ? null : sum.dom[d])}`).join(' · ');
    const card = `<div class="card"><div class="card-head"><h3>${icon('clipboard-check', 'i16')} ครั้งที่ ${round} · กรอกแล้ว ${list.length}/3 คน</h3>
        ${list.length ? `<button type="button" class="btn sm green" data-action="cc-print" data-id="${esc(rec.id)}" data-r="${round}">${icon('printer')} พิมพ์แบบสรุป</button>` : ''}</div>
      <div class="card-body"><p class="small muted">เกณฑ์ครั้งนี้: ${esc(ruleText(crit, round))}</p>
        <div class="tbl-wrap"><table class="tbl" data-no-page><thead><tr><th>กรรมการ</th><th>ชื่อ / ตำแหน่ง</th><th>วันที่ประเมิน</th>
          ${crit === 'old' ? '<th>ปฏิบัติตน (40)</th><th>ปฏิบัติงาน (60)</th><th>ผล</th>' : doms.map((d) => `<th>${esc(DOM_T[d])}</th>`).join('') + '<th>ผล</th>'}<th></th></tr></thead><tbody>${rows}</tbody></table></div>
        <div class="cc-sum"><span>${sumLine}</span><span>สรุปผลครั้งที่ ${round}: ${resBadge(sum.pass)}${sum.pass == null ? ` <small class="muted">กรอกให้ครบ 3 คนก่อน</small>` : ''}</span></div>
      </div></div>`;
    return { html: pick + head + chips + card, after: bindPick };
  }
  function bindPick() {
    const s = document.getElementById('cc-pick');
    if (s) s.addEventListener('change', () => App.go(href(s.value)));
  }

  /* ---------------------------------------------------------------- entry dialog */
  function newForm(round, e) {
    const got = new Set(e && Array.isArray(e.items) ? e.items : []);
    const rule = RULE(round);
    return NEW.filter((g) => !g.r34 || round >= 3).map((g) => `<fieldset class="cc-grp" data-dom="${g.dom}"><legend>${esc(g.t)} <span class="cc-count" data-count="${g.dom}"></span></legend>
      ${g.sub.filter((s) => !s.r34 || round >= 3).map((s) => `<div class="cc-sub"><h5>${esc(s.t)}</h5>${s.items.map(([k, t]) => `<label class="cc-it"><input type="checkbox" name="it_${k}"${got.has(k) ? ' checked' : ''}><span>${esc(t)}</span></label>`).join('')}</div>`).join('')}
      <p class="small muted">ต้องมีไม่น้อยกว่า ${rule[g.dom][1]} จาก ${rule[g.dom][0]} รายการ</p></fieldset>`).join('');
  }
  function oldForm(e) {
    const lv = (e && e.items && !Array.isArray(e.items)) ? e.items : {}, rs = (e && e.reasons) || {};
    return ['a', 'b'].map((side) => `<fieldset class="cc-grp"><legend>${esc(SIDE_T[side])} <span class="cc-count" data-count="${side}"></span></legend>
      ${OLD[side].map((tp) => `<div class="cc-sub"><h5>${esc(tp.k.slice(1))}. ${esc(tp.t)} (${tp.full} คะแนน) <span class="cc-count" data-topic="${tp.k}"></span></h5>
        ${tp.items.map((t, i) => { const k = `${tp.k}.${i + 1}`, v = Number(lv[k]) || 0;
          return `<div class="cc-old"><p>${esc(tp.k.slice(1))}.${i + 1} ${esc(t)}</p><div class="cc-lv" role="radiogroup" aria-label="ระดับคุณภาพ ข้อ ${esc(tp.k.slice(1))}.${i + 1}">${[4, 3, 2, 1].map((n) => `<label class="chip-radio"><input type="radio" name="lv_${k}" value="${n}"${v === n ? ' checked' : ''} required> ${n}</label>`).join('')}</div>
            <div class="field cc-why"${v === 1 ? '' : ' hidden'}><label>เหตุผลที่ให้ระดับ 1 <span class="req">*</span></label><input class="input" name="rs_${k}" maxlength="500" value="${esc(rs[k] || '')}"></div></div>`; }).join('')}</div>`).join('')}</fieldset>`).join('');
  }
  function evalDialog(rec, round, member) {
    const crit = rec.data.crit, e = of(rec.id, round).find((x) => x.member === member) || null;
    const staff = N().all().map((p) => N().pname(p)).filter(Boolean).sort((a, b) => a.localeCompare(b, 'th'));
    const notes = (e && e.notes) || {};
    const d = UI.dialog({
      title: `ครั้งที่ ${round} · กรรมการคนที่ ${member} · ${N().who(rec)}`, size: 'lg', submitLabel: 'บันทึกผลประเมิน',
      body: `<div class="notice">${icon('info', 'i16')}<span>${esc(CRIT_T[crit])} · เกณฑ์ครั้งนี้: ${esc(ruleText(crit, round))}</span></div>
        <div class="form-grid">
          <div class="field"><label>ชื่อกรรมการ <span class="req">*</span></label><input class="input" name="member_name" maxlength="120" required list="cc-staff" value="${esc((e && e.member_name) || '')}"></div>
          <div class="field"><label>ตำแหน่ง</label><input class="input" name="member_pos" maxlength="120" value="${esc((e && e.member_pos) || '')}"></div>
          <div class="field"><label>วันที่ประเมิน <span class="req">*</span></label><input class="input" type="date" name="eval_date" required max="${today()}" value="${esc((e && e.eval_date) || today())}"></div>
        </div><datalist id="cc-staff">${staff.map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
        ${crit === 'old' ? oldForm(e) : newForm(round, e)}
        <fieldset class="cc-grp"><legend>ข้อสังเกต ข้อเสนอแนะ จุดเด่น และจุดที่ควรพัฒนา (ไม่บังคับ)</legend>
          <div class="field"><label>ข้อเสนอแนะ</label><textarea class="textarea" name="suggest" rows="2" maxlength="2000">${esc(notes.suggest || '')}</textarea></div>
          <div class="field"><label>จุดเด่น</label><textarea class="textarea" name="strong" rows="2" maxlength="2000">${esc(notes.strong || '')}</textarea></div>
          <div class="field"><label>จุดที่ควรพัฒนา</label><textarea class="textarea" name="improve" rows="2" maxlength="2000">${esc(notes.improve || '')}</textarea></div></fieldset>
        <div class="cc-live" id="cc-live" aria-live="polite"></div>`,
      onSubmit: async (v, form) => {
        const p = { record_id: rec.id, round, member, member_name: v.member_name, member_pos: v.member_pos, eval_date: v.eval_date, seen: e ? e.updated_at : null,
          notes: Object.fromEntries(['suggest', 'strong', 'improve'].map((k) => [k, (v[k] || '').trim()]).filter(([, x]) => x)) };
        if (crit === 'old') {
          p.items = {}; p.reasons = {};
          oldKeys().forEach((k) => { const x = form.querySelector(`input[name="lv_${CSS.escape(k)}"]:checked`); if (x) p.items[k] = Number(x.value); });
          const miss = oldKeys().length - Object.keys(p.items).length;
          if (miss) throw new Error(`ยังไม่ได้ให้ระดับคุณภาพ ${miss} ข้อย่อย`);
          for (const k of oldKeys()) if (p.items[k] === 1) { const r = (form.elements['rs_' + k].value || '').trim(); if (!r) throw new Error(`ข้อ ${k.slice(1)} ให้ระดับ 1 ต้องระบุเหตุผล`); p.reasons[k] = r; }
        } else p.items = newItems(round).map(([k]) => k).filter((k) => form.elements['it_' + k] && form.elements['it_' + k].checked);
        await Store.coachSave(p);
        await load(true);
        toast('บันทึกผลประเมินแล้ว');
        App.render();
      },
    });
    const fm = d.form;
    const live = () => {
      const box = fm.querySelector('#cc-live');
      if (crit === 'old') {
        const lv = {};
        oldKeys().forEach((k) => { const x = fm.querySelector(`input[name="lv_${CSS.escape(k)}"]:checked`); if (x) lv[k] = Number(x.value); });
        fm.querySelectorAll('.cc-old').forEach((row) => { const x = row.querySelector('input:checked'); const w = row.querySelector('.cc-why'); w.hidden = !(x && x.value === '1'); w.querySelector('input').required = !w.hidden; });
        const R = calcOld(round, lv);
        fm.querySelectorAll('[data-topic]').forEach((s) => { s.textContent = '· ' + fmt(R.topics[s.dataset.topic]) + ' คะแนน'; });
        fm.querySelector('[data-count="a"]').textContent = '· ' + fmt(R.a) + ' / 40';
        fm.querySelector('[data-count="b"]').textContent = '· ' + fmt(R.b) + ' / 60';
        box.innerHTML = `<span>ให้ระดับแล้ว ${R.done}/${R.all} ข้อ</span><span>ปฏิบัติตน <b>${fmt(R.a)}</b>/40 (≥ ${R.need_a}) · ปฏิบัติงาน <b>${fmt(R.b)}</b>/60 (≥ ${R.need_b}) · รวม ${fmt(R.total)}</span>${R.complete ? resBadge(R.pass) : '<span class="badge b-neutral">ยังไม่ครบ</span>'}`;
      } else {
        const ticks = newItems(round).map(([k]) => k).filter((k) => fm.elements['it_' + k] && fm.elements['it_' + k].checked);
        const R = calcNew(round, ticks);
        Object.keys(RULE(round)).forEach((dm) => { const s = fm.querySelector(`[data-count="${dm}"]`); if (s) s.innerHTML = `· ${R[dm].n}/${R[dm].of} ${resBadge(R[dm].pass)}`; });
        box.innerHTML = Object.keys(RULE(round)).map((dm) => `<span>${esc(DOM_T[dm])} ${R[dm].n}/${R[dm].of}</span>`).join('') + resBadge(R.pass);
      }
    };
    fm.addEventListener('change', live); live();
  }

  /* ---------------------------------------------------------------- summary sheet (A4) */
  function sheet(rec, round) {
    const crit = rec.data.crit, list = of(rec.id, round), sum = roundOf(crit, round, list), doms = Object.keys(RULE(round));
    const dots = '..........................................';
    const byM = (m) => list.find((e) => e.member === m);
    const mcell = (m, f) => { const e = byM(m); return e ? f(e.result || {}) : ''; };
    const yes = (p) => (p ? 'ผ่าน' : 'ไม่ผ่าน');
    const lastDate = list.map((e) => e.eval_date).sort().pop();
    let table;
    if (crit === 'old') {
      table = `<table class="ro-tbl cc-ro"><thead><tr><th>รายการประเมิน</th><th>คนที่ 1</th><th>คนที่ 2</th><th>คนที่ 3</th><th>เฉลี่ย</th><th>เกณฑ์</th></tr></thead><tbody>
        <tr><td class="l">ด้านการปฏิบัติตน (40 คะแนน)</td>${[1, 2, 3].map((m) => `<td>${mcell(m, (R) => fmt(R.a))}</td>`).join('')}<td>${fmt(sum.a)}</td><td>≥ ${sum.need.a}</td></tr>
        <tr><td class="l">ด้านการปฏิบัติงาน (60 คะแนน)</td>${[1, 2, 3].map((m) => `<td>${mcell(m, (R) => fmt(R.b))}</td>`).join('')}<td>${fmt(sum.b)}</td><td>≥ ${sum.need.b}</td></tr>
        <tr><td class="l"><b>รวม (100 คะแนน)</b></td>${[1, 2, 3].map((m) => `<td>${mcell(m, (R) => fmt(R.total))}</td>`).join('')}<td>${sum.a == null ? '' : fmt(sum.a + sum.b)}</td><td></td></tr></tbody></table>`;
    } else {
      const subs = { pro: '1. การจัดการเรียนรู้<br>2. การส่งเสริมและสนับสนุนการจัดการเรียนรู้', soc: '1. การเรียนรู้จากกัลยาณมิตร<br>2. การเรียนรู้ร่วมกันเป็นเครือข่ายทางวิชาชีพ',
        per: round >= 3 ? '1. การมีวินัย คุณธรรม จริยธรรม และจรรยาบรรณวิชาชีพ<br>2. การพัฒนาตนเอง' : 'การมีวินัย คุณธรรม จริยธรรม และจรรยาบรรณวิชาชีพ' };
      table = `<table class="ro-tbl cc-ro"><thead><tr><th>ที่</th><th>รายการประเมิน</th><th>คนที่ 1</th><th>คนที่ 2</th><th>คนที่ 3</th><th>สรุปผลการประเมิน</th></tr></thead><tbody>
        ${doms.map((d, i) => `<tr><td>${i + 1}</td><td class="l"><b>${esc(DOM_T[d])}</b><br>${subs[d]}</td>${[1, 2, 3].map((m) => `<td>${mcell(m, (R) => (R[d] ? yes(R[d].pass) : ''))}</td>`).join('')}<td>${list.length >= 3 ? yes(sum.dom[d]) : ''}</td></tr>`).join('')}</tbody></table>`;
    }
    const noteOf = (k) => list.filter((e) => e.notes && e.notes[k]).map((e) => `<p>${list.length > 1 ? `<b>กรรมการคนที่ ${e.member}:</b> ` : ''}${esc(e.notes[k])}</p>`).join('') || `<p>${dots}${dots}</p>`;
    const box = (on) => (on ? '☑' : '☐');
    return `<div class="rp-official cc-sheet">
      <div class="ro-head"><b>แบบสรุปผลการประเมินการเตรียมความพร้อมและพัฒนาอย่างเข้ม ตำแหน่งครูผู้ช่วย</b><br>ครั้งที่ ${round} วันที่ ${esc(thDate(lastDate) || dots)}
        <br><small>${esc(crit === 'old' ? 'ตามหลักเกณฑ์ ว 19/2561 และ ว 26/2561' : 'ตามหลักเกณฑ์ ว 19/2568')}</small></div>
      <p>ชื่อผู้รับการประเมิน ${esc(N().who(rec))}<br>สถานศึกษา โรงเรียนธรรมศาสตร์คลองหลวงวิทยาคม</p>
      ${table}
      <p>ความเห็นของคณะกรรมการประเมิน &nbsp; ${box(sum.pass === true)} ผ่าน &nbsp; ${box(sum.pass === false)} ไม่ผ่าน${sum.pass == null ? ' <small>(กรรมการกรอกผลยังไม่ครบ 3 คน)</small>' : ''}</p>
      <p><b>ข้อเสนอแนะ</b></p>${noteOf('suggest')}<p><b>จุดเด่น</b></p>${noteOf('strong')}<p><b>จุดที่ควรพัฒนา</b></p>${noteOf('improve')}
      <table class="cc-signs"><tr>${[1, 2, 3].map((m) => { const e = byM(m);
        return `<td>(ลงชื่อ)${dots}${m === 1 ? 'ประธานกรรมการ' : 'กรรมการ'}<br>(${esc(e ? e.member_name : dots)})<br>ตำแหน่ง ${esc((e && e.member_pos) || dots)}<br>วันที่ ${esc(e ? thDate(e.eval_date) : dots)}</td>`; }).join('')}</tr></table>
    </div>`;
  }
  function printDialog(rec, round) {
    const html = sheet(rec, round);
    UI.dialog({
      title: `แบบสรุปผล ครั้งที่ ${round} · ${N().who(rec)}`, size: 'lg', submitLabel: 'พิมพ์ / บันทึกเป็น PDF', cancelLabel: 'ปิด',
      body: `<div class="rp-preview">${html}</div>`,
      onSubmit: () => { printSheet(html); return false; },
    });
  }
  function printSheet(html) {
    let el = document.getElementById('print-sheet');
    if (!el) { el = document.createElement('div'); el.id = 'print-sheet'; document.body.appendChild(el); }
    el.innerHTML = html;
    document.body.classList.add('printing-sheet');
    const done = () => { document.body.classList.remove('printing-sheet'); el.innerHTML = ''; window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    window.print();
  }

  const recOf = (id) => (Store.records.coaching || []).find((x) => x.id === id);
  const ACTIONS = {
    'cc-eval': async (b) => { const x = recOf(b.dataset.id); if (!x) return; await N().load(); evalDialog(x, Number(b.dataset.r), Number(b.dataset.m)); },
    'cc-print': (b) => { const x = recOf(b.dataset.id); if (x) printDialog(x, Number(b.dataset.r)); },
    'cc-del': async (b) => {
      const e = evals.find((x) => x.id === b.dataset.eid);
      if (!e || !(await UI.confirm(`ลบผลประเมินของกรรมการคนที่ ${e.member} (ครั้งที่ ${e.round})? · พิมพ์กรอกใหม่ได้ภายหลัง`, { title: 'ลบผลประเมิน', ok: 'ลบ', tone: 'danger' }))) return;
      await Store.coachDelete(e.id); await load(true); toast('ลบผลประเมินแล้ว'); App.render();
    },
  };

  window.Coach = { page, ACTIONS, load, has, passCount, _test: { NEW, OLD, RULE, OLD_NEED, newItems, oldKeys, calcNew, calcOld, roundOf, sheet, setEvals: (l) => { evals = l; } } };
})();
