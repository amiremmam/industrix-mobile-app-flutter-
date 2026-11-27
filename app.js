/* ═══════════════════════════════════════════════════════════
   INDUSTRIX — B2B Industrial Procurement Platform
   Factory + Supplier portals • Smart Cart • Hybrid Shipping
   Directory • Technicians • Consultants • Notifications
   OTP Gate • Quotes • Chat • Settings • Offline Mode
   ═══════════════════════════════════════════════════════════ */
'use strict';

/* ───────────── MOCK DATA ───────────── */
const VAT = 0.14;

const CATEGORIES = {
  parts: ['كل القطع', 'أوتوميشن وPLC', 'إنفرترات ومحركات', 'حساسات وقياس', 'ميكانيكا ونقل حركة', 'نيوماتيك وهيدروليك', 'طلمبات ومحابس'],
  mro: ['كل المستلزمات', 'زيوت وشحوم', 'عدد وقياس', 'فلاتر', 'سلامة PPE'],
  raw: ['كل الخامات', 'إضافات غذائية', 'أعلاف وتغذية', 'كيماويات معالجة', 'بوليمرات'],
  machines: ['كل الماكينات', 'خطوط تعبئة', 'معدات مرافق', 'مناولة وأوناش'],
};

const PRODUCTS = [
  {
    id:'p1', name:'وحدة تحكم PLC منطقية Siemens S7-1200 CPU 1214C', nameEn:'PLC CPU 1214C DC/DC/DC',
    track:'parts', cat:'أوتوميشن وPLC', part:'6ES7 214-1AG40-0XB0', cas:'—', unit:'قطعة', emoji:'🧠', master:'Siemens S7-1200',
    desc:'وحدة PLC مدمجة 14 DI / 10 DO ترانزستور، ذاكرة عمل 100KB — أصلية بكرتون مختوم.',
    alts:[{id:'p13',rel:'exact',note:'نفس الماستر — نسخة AC/DC/RLY'},{id:'p11',rel:'functional',note:'بديل وظيفي — يحتاج نقل برنامج وهاردوير وHMI'},{id:'p12',rel:'functional',note:'بديل وظيفي — يحتاج نقل برنامج وهاردوير وHMI'}],
    suppliers:[
      {id:'s1', name:'الشركة الهندسية للأتمتة', badge:'وكيل معتمد', price:6850, vat:false, stock:'متوفر', dist:1.2, warranty:365, eta:1, rating:4.9, origin:'ألمانيا', tiers:[[1,6850],[5,6550],[10,6200]]},
      {id:'s2', name:'النيل للتوريدات الكهربائية', badge:'موزع موثق', price:7120, vat:true, stock:'متوفر', dist:3.8, warranty:180, eta:2, rating:4.6, origin:'ألمانيا', tiers:[[1,7120],[10,6800]]},
      {id:'s3', name:'اتيكو للتجارة الصناعية', badge:'مستورد موازٍ', price:6490, vat:true, stock:'توريد بالطلب', dist:6.1, warranty:90, eta:4, rating:4.2, origin:'ألمانيا', tiers:[[1,6490],[3,6390]]},
    ]
  },
  {
    id:'p2', name:'إنفرتر VFD 18.5kW — ABB ACS580', nameEn:'VFD ACS580-01-038A-4 · 18.5kW',
    track:'parts', cat:'إنفرترات ومحركات', part:'ACS580-01-038A-4', cas:'—', unit:'قطعة', emoji:'⚡', master:'ABB ACS580',
    dataState:'review', dataNote:'القدرة والتيار والحماية (IP21) مثبتة على مرجع التوزيع الفني لرقم الصنف. يجب مطابقة تيار المحرك ونمط الحمل والفرملة وخيارات التصنيف من النشرة الفنية قبل الطلب.',
    desc:'محرك تردد متغير 18.5kW / 38A / IP21 حسب مرجع التوزيع لرقم الصنف — مراجعة تيار المحرك ونمط الحمل والحرارة والفرملة والاتصالات إلزامية قبل الاختيار.',
    suppliers:[
      {id:'s4', name:'دلتا للإلكترونيات الصناعية', badge:'وكيل معتمد', price:9400, vat:false, stock:'متوفر', dist:2.4, warranty:730, eta:1, rating:4.8, origin:'السويد', tiers:[[1,9400],[4,8950]]},
      {id:'s1', name:'الشركة الهندسية للأتمتة', badge:'وكيل معتمد', price:9850, vat:false, stock:'متوفر', dist:1.2, warranty:365, eta:1, rating:4.9, origin:'السويد', tiers:[[1,9850]]},
    ]
  },
  {
    id:'p3', name:'رولمان بلي 6205-2RS Japanese', nameEn:'Deep Groove Ball Bearing 6205-2RS',
    track:'parts', cat:'ميكانيكا ونقل حركة', part:'6205-2RS', cas:'—', unit:'قطعة', emoji:'⚙️', master:'SKF 6205-2RS',
    dataState:'review', dataNote:'العلامة المصنعة والخلوص والتحميل تُثبت من عبوة القطعة وفاتورة المورد المعتمدة مع كل شحنة — ولا تُقارن بشهادات سلامة غذائية.',
    desc:'رولمان بلي محكم الغلق 25×52×15 mm — العلامة والخلوص والتحميل تُطابق مع بيانات المصنع عند الاستلام.',
    suppliers:[
      {id:'s5', name:'مصر للكرات والمكونات', badge:'مصنع محلي', price:145, vat:false, stock:'متوفر', dist:4.5, warranty:365, eta:1, rating:4.7, origin:'مصر', tiers:[[1,145],[50,132],[200,118]]},
      {id:'s2', name:'النيل للتوريدات الكهربائية', badge:'موزع موثق', price:168, vat:true, stock:'متوفر', dist:3.8, warranty:90, eta:1, rating:4.6, origin:'اليابان', tiers:[[1,168],[100,150]]},
    ]
  },
  {
    id:'p4', name:'حساس حرارة PT100 عاملي 0-200°C', nameEn:'PT100 Temperature Sensor',
    track:'parts', cat:'حساسات وقياس', part:'TR01-PT100-A', cas:'—', unit:'قطعة', emoji:'🌡️', master:'PT100 Class A',
    desc:'حساس PT100 مجس عمودي بطول 150mm مع جلبة ستانلس — دقة Class A.',
    suppliers:[
      {id:'s6', name:'إيفا للصناعات الدقيقة', badge:'موزع موثق', price:320, vat:true, stock:'متوفر', dist:5.0, warranty:180, eta:2, rating:4.5, origin:'ألمانيا', tiers:[[1,320],[20,290]]},
    ]
  },
  {
    id:'p5', name:'زيت هيدروليك ISO VG 46 برميل 200L', nameEn:'Hydraulic Oil ISO VG46 200L',
    track:'mro', cat:'زيوت وشحوم', part:'HYD-46-200', cas:'—', unit:'برميل', emoji:'🛢️', master:'Total Hydraulics',
    desc:'زيت هيدروليك مضاد للزبدة من Total — برميل فولاذي 200 لتر، شهادة تحليل مرفقة.',
    suppliers:[
      {id:'s7', name:'المصرية للزيوت والشحوم', badge:'وكيل معتمد', price:4850, vat:false, stock:'متوفر', dist:2.0, warranty:0, eta:1, rating:4.8, origin:'فرنسا', tiers:[[1,4850],[4,4520]]},
    ]
  },
  {
    id:'p6', name:'كاميرا حرارية فحص كهربائي 640×512', nameEn:'Thermal Camera 640×512',
    track:'mro', cat:'عدد وقياس', part:'TC-640PRO', cas:'—', unit:'جهاز', emoji:'📷', master:'Thermal Camera 640',
    desc:'كاميرا حرارية احترافية بدقة 640×512 وحساسية حرارية 50mK — للفحص الميداني.',
    suppliers:[
      {id:'s8', name:'تكنول للتجهيزات', badge:'موزع موثق', price:28900, vat:false, stock:'متوفر', dist:7.3, warranty:365, eta:3, rating:4.6, origin:'كوريا', tiers:[[1,28900]]},
    ]
  },
  {
    id:'p7', name:'حمض الستريك أحادي الماء E330 — 25 كجم', nameEn:'Citric Acid Monohydrate E330 · 25kg',
    track:'raw', cat:'إضافات غذائية', part:'ADD-E330-25', cas:'5949-29-1', unit:'شيكارة', emoji:'🧪', master:'Citric Acid E330',
    dataState:'fixed', dataNote:'E330 / INS 330 = حمض الستريك أحادي الماء، CAS 5949-29-1 (اللامائي 77-92-9). البطاقة مطابقة لتصنيف FAO/JECFA وتُلزم بشهادة COA للتشغيلة المستلمة.',
    desc:'حمض ستريك أحادي الماء درجة غذائية — شيكارة 25 كجم. «Food Grade» ليست شهادة: يلزم COA خاص بالتشغيلة + SDS + صلاحية + اعتماد الجودة داخل مصنعك قبل الاستخدام.',
    suppliers:[
      {id:'s9', name:'الشرقية للكيماويات الغذائية', badge:'وكيل معتمد', price:920, vat:false, stock:'متوفر', dist:8.4, warranty:0, eta:2, rating:4.7, origin:'الصين', tiers:[[1,920],[20,855],[50,810]]},
      {id:'s10', name:'الأهرام للإضافات الغذائية', badge:'مصنع محلي', price:965, vat:false, stock:'متوفر', dist:11.2, warranty:0, eta:3, rating:4.4, origin:'مصر', tiers:[[1,965],[10,910]]},
    ]
  },
  {
    id:'p8', name:'بريمكس فيتامينات للدواجن 25kg', nameEn:'Poultry Premix Vitamins',
    track:'raw', cat:'أعلاف وتغذية', part:'PRX-POL-25', cas:'—', unit:'شيكارة', emoji:'🌾', master:'Poultry Premix',
    desc:'بريمكس فيتامينات ومعادن للدواجن — تغطية احتياجات NRC مع COA معملية.',
    suppliers:[
      {id:'s9', name:'الشرقية للكيماويات الغذائية', badge:'وكيل معتمد', price:1350, vat:false, stock:'متوفر', dist:8.4, warranty:0, eta:2, rating:4.7, origin:'هولندا', tiers:[[1,1350],[10,1240]]},
    ]
  },
  {
    id:'p9', name:'كرتون مضلع تعبئة 3 طبقات مقاس 40×30×25', nameEn:'Corrugated Carton 3-Ply',
    track:'machines', cat:'التغليف', part:'CT-403025', cas:'—', unit:'قطعة', emoji:'📦', master:'Corrugated B-Flute',
    desc:'كرتون مضلع B-Flute أبيض مطبوع حتى لونين — حد أدنى 500 قطعة ومضاعفات 500.',
    moq:500, packStep:500,
    suppliers:[
      {id:'s11', name:'النيل للتغليف والكراتين', badge:'مصنع محلي', price:18, vat:false, stock:'متوفر', dist:4.0, warranty:0, eta:3, rating:4.8, origin:'مصر', tiers:[[500,18],[2000,15.5],[10000,13.8]]},
    ]
  },
  {
    id:'p10', name:'خط تعبئة سوائل أوتوماتيك 6 محطات', nameEn:'Automatic Liquid Filling Line 6-Head',
    track:'machines', cat:'خطوط تعبئة', part:'FLL-6H-STD', cas:'—', unit:'خط', emoji:'🏭', master:'Liquid Filling Line',
    desc:'خط تعبئة أوتوماتيك 6 رؤوس ستانلس 304 — يُدار كمشروع: URS ← عرض فني ← FAT/SAT ← تركيب واختبار أداء، وليس شراءً فوريًا من الكتالوج.',
    project:true,
    suppliers:[
      {id:'s12', name:'أورينتال لمعدات التعبئة', badge:'مصنع محلي', price:485000, vat:true, stock:'توريد بالطلب', dist:15.0, warranty:730, eta:45, rating:4.9, origin:'إيطاليا', tiers:[[1,485000]]},
    ]
  },
  /* ─── عيلة PLC: بدائل من ماسترات مختلفة لنفس الحاجة ─── */
  {
    id:'p11', name:'وحدة PLC Omron CP1H CPU 40 نقطة', nameEn:'Omron CP1H-X40DT',
    track:'parts', cat:'أوتوميشن وPLC', part:'CP1H-X40DT-D', cas:'—', unit:'قطعة', emoji:'🔄', master:'Omron CP1H',
    desc:'وحدة PLC مدمجة 24 DI / 16 DO ترانزستور — بديل وظيفي معتمد لـ Siemens S7-1200 في تطبيقات التحكم المماثلة.',
    alts:[{id:'p1',rel:'functional',note:'بديل وظيفي — يحتاج نقل برنامج وهاردوير وHMI'},{id:'p12',rel:'functional',note:'بديل وظيفي — ماركة أخرى، نقل برنامج كامل'},{id:'p13',rel:'functional',note:'بديل وظيفي — Siemens لكن نسخة تغذية/مخارج مختلفة'}],
    suppliers:[
      {id:'s13', name:'يوكوجاوا للتجارة الصناعية', badge:'وكيل معتمد', price:6150, vat:false, stock:'متوفر', dist:3.2, warranty:365, eta:2, rating:4.7, origin:'اليابان', tiers:[[1,6150],[5,5900]]},
      {id:'s14', name:'الدلتا للأتمتة والأنظمة', badge:'موزع موثق', price:6480, vat:true, stock:'متوفر', dist:1.8, warranty:180, eta:1, rating:4.5, origin:'اليابان', tiers:[[1,6480]]},
    ]
  },
  {
    id:'p12', name:'PLC Mitsubishi FX5U-32MR', nameEn:'Mitsubishi FX5U-32MR',
    track:'parts', cat:'أوتوميشن وPLC', part:'FX5U-32MR/ES', cas:'—', unit:'قطعة', emoji:'🔄', master:'Mitsubishi FX5',
    desc:'وحدة PLC مدمجة 16 DI / 16 DO ريليه — الحل الاقتصادي للوحة تحكم صغيرة ومتوسطة.',
    alts:[{id:'p1',rel:'functional',note:'بديل وظيفي — يحتاج نقل برنامج وهاردوير وHMI'},{id:'p11',rel:'functional',note:'بديل وظيفي — ماركة أخرى، نقل برنامج كامل'},{id:'p13',rel:'functional',note:'بديل وظيفي — Siemens لكن نسخة تغذية/مخارج مختلفة'}],
    suppliers:[
      {id:'s15', name:'فار إيست للصناعات', badge:'مستورد موازٍ', price:5890, vat:true, stock:'متوفر', dist:5.5, warranty:90, eta:3, rating:4.4, origin:'اليابان', tiers:[[1,5890],[10,5600]]},
      {id:'s16', name:'المنصورة للتوريدات', badge:'موزع موثق', price:6250, vat:true, stock:'متوفر', dist:2.9, warranty:180, eta:2, rating:4.6, origin:'اليابان', tiers:[[1,6250]]},
    ]
  },
  {
    id:'p13', name:'وحدة PLC Siemens S7-1200 CPU 1214C AC/DC/RLY', nameEn:'S7-1200 CPU 1214C AC/DC/RLY',
    track:'parts', cat:'أوتوميشن وPLC', part:'6ES7 214-1BG40-0XB0', cas:'—', unit:'قطعة', emoji:'🔄', master:'Siemens S7-1200',
    dataState:'fixed', dataNote:'النسخة AC/DC/RLY تحمل رقم الصنف 6ES7 214-1BG40-0XB0: تغذية 120/240VAC، مداخل 24VDC، ومخارج ريليه — مطابقة لكتالوج Siemens.',
    desc:'نسخة AC/DC/RLY — تغذية 120/240VAC، مداخل رقمية 24VDC، ومخارج ريليه. لا تفترض مداخل 220VAC بسبب وصف AC/DC/RLY.',
    alts:[{id:'p1',rel:'exact',note:'نفس الماستر — النسخة DC/DC/DC'},{id:'p11',rel:'functional',note:'بديل وظيفي — يحتاج نقل برنامج وهاردوير وHMI'},{id:'p12',rel:'functional',note:'بديل وظيفي — يحتاج نقل برنامج وهاردوير وHMI'}],
    suppliers:[
      {id:'s1', name:'الشركة الهندسية للأتمتة', badge:'وكيل معتمد', price:7050, vat:false, stock:'متوفر', dist:1.2, warranty:365, eta:1, rating:4.9, origin:'ألمانيا', tiers:[[1,7050],[5,6750]]},
      {id:'s3', name:'اتيكو للتجارة الصناعية', badge:'مستورد موازٍ', price:6720, vat:true, stock:'توريد بالطلب', dist:6.1, warranty:90, eta:4, rating:4.2, origin:'ألمانيا', tiers:[[1,6720]]},
    ]
  },
];

const PORTALS = [
  {key:'parts', icon:'⚙️', label:'قطع الغيار', bg:'#DBEAFE'},
  {key:'mro', icon:'🧰', label:'مستلزمات MRO', bg:'#FEF3C7'},
  {key:'raw', icon:'🧪', label:'خامات وإضافات', bg:'#DCFCE7'},
  {key:'machines', icon:'🏭', label:'ماكينات وخطوط', bg:'#E0E7FF'},
  {key:'companies', icon:'🏢', label:'شركات موثقة', bg:'#FCE7F3'},
  {key:'technicians', icon:'🔧', label:'فنيون تركيب', bg:'#FFEDD5'},
  {key:'consultants', icon:'👨‍🔬', label:'استشاريون', bg:'#CCFBF1'},
  {key:'urgent', icon:'🚨', label:'طلب عاجل', bg:'#FEE2E2', urgent:true},
];

const TECHNICIANS = [
  {id:'t1', name:'م. محمود عبد الرحمن', spec:'فنيون إنفرترات ودوائر تحكم PLC', rating:4.9, jobs:84, dist:0.8, price:2500, eta:'30–60 دقيقة', avail:true, tags:['Siemens TIA','ABB Drives','Thermal'], badge:'مستقل معتمد'},
  {id:'t2', name:'م. حسن إبراهيم', spec:'تركيبات ميكانيكية وخطوط تعبئة', rating:4.7, jobs:52, dist:1.5, price:3000, eta:'ساعة–ساعتين', avail:true, tags:['GMP Lines','Sanitary Weld'], badge:'شركة صيانة'},
  {id:'t3', name:'م. وائل سامي', spec:'صيانة ميكانيكية عامة ومحابس', rating:4.5, jobs:31, dist:2.2, price:1800, eta:'فوري — متاح الآن', avail:true, tags:['Emergency 24h'], badge:'مستقل'},
];

const CONSULTANTS = [
  {id:'c1', name:'د. نيرة حسان', field:'استشارات إضافات غذائية وخلطات', rating:4.9, sessions:120, price:1500, mode:'عن بُعد + ميداني', badge:'خبيرة معتمدة'},
  {id:'c2', name:'م. عادل محفوظ', field:'تحسين كفاءة الطاقة والجودة', rating:4.8, sessions:76, price:2000, mode:'ميداني', badge:'استشاري صناعي'},
  {id:'c3', name:'د. سلمى رضا', field:'معالجة مياه وبيئة مصنع', rating:4.6, sessions:44, price:1200, mode:'عن بُعد', badge:'خبيرة معتمدة'},
];

const DIRECTORY = {
  companies: [
    {name:'الشركة الهندسية للأتمتة', cat:'قطع غيار ومعدات', zone:'العاشر — المنطقة الصناعية B1', rating:4.9, verified:'وكيل معتمد', jobs:210, specs:['PLC','إنفرترات','حساسات'], badge:'⭐ موثق ضريبياً'},
    {name:'مصر للكرات والمكونات', cat:'ميكانيكا ونقل حركة', zone:'العاشر — المنطقة الصناعية A3', rating:4.7, verified:'مصنع محلي', jobs:340, specs:['رولمان','سيور','جنازير'], badge:'🏭 مصنّع محلي'},
    {name:'المصرية للزيوت والشحوم', cat:'مستلزمات MRO', zone:'العاشر — المنطقة الصناعية A2', rating:4.8, verified:'وكيل معتمد', jobs:180, specs:['زيوت','شحوم','سوائل هيدروليك'], badge:'⭐ موثق ضريبياً'},
    {name:'تكنو سيرفيس للتركيبات', cat:'صيانة وتركيبات', zone:'العاشر — المنطقة الصناعية A2', rating:4.8, verified:'شركة خدمات', jobs:96, specs:['PLC','خطوط تعبئة','صيانة سنوية'], badge:'🔧 خدمات'},
    {name:'الشرقية للكيماويات الغذائية', cat:'خامات وإضافات', zone:'العاشر — المنطقة الصناعية C', rating:4.7, verified:'وكيل معتمد', jobs:150, specs:['E-additives','بريمكسات','COA'], badge:'⭐ موثق ضريبياً'},
  ],
  technicians: TECHNICIANS,
  consultants: CONSULTANTS,
};

const NOTIFICATIONS = [
  {icon:'💬', title:'عرض سعر جديد — مصنع aurora للتعبئة', sub:'طلب تسعير مجهول (Blind RFQ) — قبل دقيقتين', time:'الآن', unread:true},
  {icon:'🚚', title:'شحنة PO-2487 خرجت للبوابة', sub:'موعد الوصول المتوقع: اليوم 11:00 صباحاً', time:'قبل 25 دقيقة', unread:true},
  {icon:'⭐', title:'تقييم 5 نجوم على توريد VFD', sub:'من عميل Delta Foods — شكراً لسرعة التجهيز', time:'قبل ساعتين', unread:true},
  {icon:'📦', title:'تأكيد مخزون: 12 عرضاً حُدّث', sub:'عروضك سارية 72 ساعة — أعد التأكيد من المتجر', time:'أمس', unread:false},
  {icon:'🛡️', title:'توثيق ETA مفعّل بنجاح', sub:'UUID: ETA-2026-88412 — فواتيرك تصدر إلكترونياً', time:'أمس', unread:false},
];

const RFQS = [
  {id:'r1', title:'طلب تسعير — 50 رولمان بلي 6205-2RS', from:'مصنع aurora • Blind RFQ', ago:'منذ ساعتين', qty:'50 قطعة', urgent:false, meta:'دفع آجل مقبول • استلام على البوابة'},
  {id:'r2', title:'طلب عرض سعر — PLC S7-1200 CPU 1214C', from:'مصنع Delta Foods • Opt-In', ago:'منذ 5 ساعات', qty:'4 قطع', urgent:false, meta:'تركيب متزامن مطلوب — فني معتمد'},
  {id:'r3', title:'طلب عينة معملية — E330 + شهادة COA', from:'مصنع Orion Dairy', ago:'أمس', qty:'عيّنة 1 كجم', urgent:false, meta:'قرار الشراء خلال 48 ساعة'},
  {id:'r4', title:'🚨 طوارئ — VFD 5.5KW متوقف الخط', from:'مصنع Everest • Blind RFQ', ago:'منذ 20 دقيقة', qty:'قطعة واحدة — اليوم', urgent:true, meta:'أولوية قصوى — خط إنتاج واقف'},
];

let ORDER_SEQ = 2500;
const ORDERS = [
  {id:'PO-2481', buyerOrg:'مصنع الدلتا للصناعات الغذائية', sellerOrg:'الشركة الهندسية للأتمتة', assignedTo:'الشركة الهندسية للأتمتة',
   shipping:{supplier:'فاست لاين للنقل',price:640,vehicle:'شاحنة 10 طن',eta:'48–72 ساعة',status:'won',time:'أمس',courier:{name:'أ/ طارق صابر',role:'قائد شاحنة',phone:'0106 445 2211',wa:'01064452211',plate:'ط س م 7712',vehicle:'شاحنة 10 طن',rating:4.8}}, title:'سلة مشتريات — قطع غيار + MRO', total:31480, status:'قيد التجهيز', step:2,
   steps:['تم الاستلام','تأكيد المورد','الشحن','التسليم','التركيب'],
   meta:'3 موردين • شحن مجمع عبر 3PL • ETA بعد 48 ساعة', date:'اليوم 09:41',
   items:['PLC S7-1200 ×2','إنفرتر VFD ×1','رولمان 6205 ×20'], otp:null},
  {id:'PO-2470', buyerOrg:'مصنع الدلتا للصناعات الغذائية', sellerOrg:'الشرقية للكيماويات الغذائية', assignedTo:'الشرقية للكيماويات الغذائية',
   shipping:{supplier:'ترانس مينا للشحن',price:1250,vehicle:'مقطورة 18 طن',eta:'24 ساعة',status:'won',time:'أمس',courier:{name:'أ/ ياسر ناصر',role:'مشرف تشغيل',phone:'0122 331 8890',wa:'01223318890',plate:'م ن ا 5120',vehicle:'مقطورة 18 طن',rating:4.6}}, title:'خامات غذائية — E330 + بريمكس', total:227000, status:'في الطريق', step:3,
   steps:['تم الاستلام','تأكيد المورد','الشحن','التسليم','الفحص'],
   meta:'شحن مباشر مبرد من مورد — وصول متوقع غداً 11:00', date:'أمس',
   items:['E330 ×20 شيكارة','بريمكس ×10 شيكارة'], otp:null},
  {id:'PO-2455', buyerOrg:'مصنع الدلتا للصناعات الغذائية', sellerOrg:'نبض للصيانة الصناعية', assignedTo:'نبض للصيانة الصناعية', forTypes:['تركيبات'], title:'فني تركيب PLC — خط التعبئة 2', total:3000, status:'بانتظار وصول البضاعة', step:1,
   steps:['تم الترسية','وصول البضاعة','التحرك','التركيب','التسليم'],
   meta:'🟡 محجوز — ممنوع التحرك حتى تأكيد بوابة المصنع', date:'قبل 3 أيام',
   items:['خدمة تركيب — فني معتمد'], otp:null, serviceOrder:true, forTypes:['تركيبات'],
   tech:{name:'م. محمود عبد الرحمن', spec:'PLC & Drives',company:'نبض للصيانة الصناعية',visitType:'install',stage:0,steps:['الترسية','تأكيد البوابة','جاهزية الموقع','وصول الفني','التنفيذ','اختبار وقبول'],timeline:[{at:Date.now()-3*864e5,stage:0,by:'نبض للصيانة الصناعية'}]}},
];

const MACHINE_ASSETS = [
  {name:'خط التعبئة 2', spec:'PLC Siemens S7-1200 + VFD 5.5KW + حساس PT100', parts:'6 قطع غيار مسجلة'},
  {name:'خط التعبئة 4', spec:'PLC Omron CP1H + سير ناقل + رولمان', parts:'4 قطع غيار مسجلة'},
  {name:'غلاية بخار 2 طن', spec:'محابس بخار + بساتم + PT100', parts:'8 قطع غيار مسجلة'},
];

const SUPPLIER_LEADS = [
  {id:'l1', name:'مصنع الراشد للألبان', badge:'opt-in', sector:'ألبان وأغذية', region:'العاشر — المنطقة الصناعية 3', match:'يستهلك زيوت وشحوم غذائية + بريمكسات', note:'فعّل «استقبال كتالوجات الموردين» منذ 12 يوماً', need:'توريدات', saved:false},
  {id:'l2', name:'مصنع أورورا للتعبئة', badge:'blind', sector:'تعبئة وتغليف', region:'العاشر — المنطقة الصناعية 1', match:'طلب تسعير مجهول: 20 رولمان بلي 6205', note:'Blind RFQ — هوية المصنع مخفية حتى الترسية', need:'توريدات', saved:false},
  {id:'l3', name:'مجموعة دلتا للمشروبات', badge:'opt-in', sector:'مشروبات', region:'العاشر — المنطقة الصناعية 2', match:'يبحث عن بدائل مستوردة لزيوت الهيدروليك', note:'كثافة طلب حرارية: 7 عمليات بحث هذا الأسبوع', need:'توريدات', saved:false},
  {id:'l4', name:'ورشة إفرست للمعالجة', badge:'blind', sector:'صناعات غذائية', region:'السادس من أكتوبر', match:'طلب تسعير مجهول: إضافات E-series درجة غذائية', note:'Blind RFQ — قرارات الشراء خلال 48 ساعة', need:'توريدات', saved:false},
  {id:'l5', name:'مصنع السدو للأثاث', badge:'opt-in', sector:'أثاث ومعدن', region:'العاشر — المنطقة الصناعية 5', match:'يحتاج تركيب خط نقل جديد + صيانة دورية لمضخات', note:'طلب خدمة — عطاء خلال 5 أيام', need:'تركيبات', saved:false},
  {id:'l6', name:'شركة صفا للتوريدات', badge:'blind', sector:'مواد خام', region:'العاشر — المنطقة الصناعية 3', match:'طلب شحن مجهول: نقل 6 شاحنات مواد خام — المنطقة الصناعية ⇄ ميناء السخنة', note:'Blind RFQ — compares 4 carriers', need:'شحن', saved:false,
    req:{qty:'6 شاحنات — مواد خام (بلاستيك خام / كيماويات خام)',neededBy:'خلال 5 أيام عمل',budget:'',payment:'تحويل بنكي — بعد التسليم',cargo:'مواد خام غير خطرة — تغليف على منصات',pickup:'العاشر من رمضان — المنطقة الصناعية 3 — مخزن العميل',drop:'ميناء السخنة — رصيف الشحن رقم 4 — برج المراقبة',special:'رافعة شوكية للتحميل — تأمين بضائع مشمول — توصيل نهاري فقط'}},
  {id:'l7', name:'مصنع الفردوس للبتروكيماويات', badge:'opt-in', sector:'بتروكيماويات', region:'السخنة', match:'عطل طارئ في لوحة تحكم Siemens — يطلب فني PLC متاح الآن', note:'🚨 بلاغ طوارئ — الأولوية قصوى', need:'فردي', saved:false},
];
/* 📌 الرادار يعرض فقط الطلبات المطابقة لنوع نشاط الحساب — لا يُرسل نفس الطلب لكل الموردين */
function leadNeeds(){
  const t=state.accountType||'';
  if(t.includes('توريدات'))return['توريدات'];
  if(t.includes('تركيبات'))return['تركيبات'];
  if(t.includes('شحن'))return['شحن'];
  if(t.includes('فردي'))return['فردي'];
  return['توريدات','تركيبات','شحن','فردي'];
}
function leadsForMe(){const n=leadNeeds();return DB.leads.filter(l=>n.includes(l.need));}
/* خريطة بيئة المورد → نوع الطلب — لفلترة الطلبات الواردة حسب النشاط */
const ENV_NEED={supplies:'توريدات',install:'تركيبات',freelance:'فردي',shipping:'شحن'};
function ordersForMe(){const need=ENV_NEED[supplierEnv().key]||'توريدات';return DB.orders.filter(o=>(o.forTypes||['توريدات']).includes(need));}
/* alias آمن يُستخدم في الواجهات بعد إضافة العزل بالجهة */


/* ─── بيئات الموردين — كل نوع نشاط له واجهة ومؤشرات وخدمات مختلفة ─── */
const SUPPLIER_ENVS={
  supplies:{
    key:'supplies',icon:'📦',label:'شركة توريدات',
    nav:{home:'لوحة المبيعات',leads:'رادار الطلب',tracking:'التتبع',cycles:'الدورات',store:'متجري',quotes:'العروض',more:'المزيد'},
    hero:{badge:'📦 بوابة المورد — شركة توريدات صناعية',line1:'مبيعات هذا الشهر',line2:'من 23 طلبية — 74% من المستهدف',meta:['🎯 عملاء محتملون جدد','📈 +12% عن الشهر الماضي','✅ موثق ETA + وكيل معتمد']},
    stats:[{icon:'📦',label:'عروض نشطة',value:'48',color:'var(--blue)',view:'store'},{icon:'💬',label:'عروض أسعار',value:'12',color:'var(--green)',view:'quotes'},{icon:'⏰',label:'بانتظار رد',value:'5',color:'var(--amber)',view:'quotes'}],
    alerts:[{icon:'📩',text:'طلب تسعير جديد — مصنع أورورا (Blind RFQ)',view:'quotes'},{icon:'🚚',text:'شحنة PO-2487 خرجت للبوابة — عميل Delta Foods',view:'quotes'},{icon:'⭐',text:'تقييم جديد 5★ على توريد VFD الشهر الماضي',view:'more'}],
    leadsTitle:'🎯 رادار العملاء المحتملين',leadsSub:'مقيد بـ Opt-In + Blind RFQ — صفر كشف لبيانات المصانع',
    storeTitle:'🏪 متجري',storeSub:'أصنافي المنشورة',addLabel:'+ إضافة صنف',uploadLabel:'📊 رفع Excel',
    quotesTitle:'💬 طلبات التسعير الواردة',quotesSub:'RFQS نشطة',quoteBtn:'⚡ قدّم عرضك الآن',
    quoteItems:RFQS,
    moreTitle:'⚙️ إعدادات المورد',moreSub:'الملف التجاري • توثيق ETA • الفريق • حدود العروض',company:'الشركة الهندسية للأتمتة',team:[['م. كريم سامي','مدير مبيعات — كامل الصلاحيات','owner'],['م. لينا عادل','مهندسة عروض أسعار','sales'],['م. هاني مصطفى','أمين مخزن','stock']]
  },
  install:{
    key:'install',icon:'🔧',label:'شركة تركيبات وصيانة',
    nav:{home:'لوحة العمليات',leads:'فرص العقود',tracking:'التتبع',cycles:'الدورات',store:'خدماتي',quotes:'طلبات الخدمة',more:'المزيد'},
    hero:{badge:'🔧 بوابة المورد — شركة تركيبات وصيانة',line1:'إيرادات هذا الشهر',line2:'من 18 عقد خدمة — 68% من المستهدف',meta:['🎯 عقود صيانة جديدة','📈 +8% عن الشهر الماضي','✅ فريق فنيين معتمدون']},
    stats:[{icon:'🔧',label:'عقود نشطة',value:'18',color:'var(--blue)',view:'store'},{icon:'💬',label:'طلبات خدمة',value:'9',color:'var(--green)',view:'quotes'},{icon:'⏰',label:'زيارات مجدولة',value:'4',color:'var(--amber)',view:'quotes'}],
    alerts:[{icon:'📩',text:'طلب تركيب خط نقل — مصنع السدو للأثاث',view:'quotes'},{icon:'🚨',text:'بلاغ طارئ — مضخة معطلة في مصنع النور',view:'quotes'},{icon:'⭐',text:'تقييم 5★ على عقد صيانة شهري',view:'more'}],
    leadsTitle:'🎯 فرص عقود الصيانة',leadsSub:'مشاريع تركيب + صيانة دورية — محمية الهوية',
    storeTitle:'🔧 خدماتي وباقاتي',storeSub:'باقات الصيانة والتركيب',addLabel:'+ إضافة باقة',uploadLabel:'📊 رفع كتالوج الخدمات',
    storeItems:[
      {id:'svc1',icon:'🏭',title:'تركيب خطوط نقل صناعية',sub:'تصميم + تنفيذ + اختبار — خلال 5 أيام',price:'من 45,000 ج.م',tag:'عقد'},
      {id:'svc2',icon:'🔩',title:'صيانة دورية للمضخات',sub:'زيارة شهرية + كشف دوري + تقرير',price:'8,500 ج.م/شهر',tag:'عقد'},
      {id:'svc3',icon:'⚡',title:'صيانة لوحات كهرباء',sub:'فحص + إصلاح + ضمان 90 يوم',price:'من 3,500 ج.م',tag:'زيارة'},
    ],
    quotesTitle:'💬 طلبات الخدمة الواردة',quotesSub:'طلبات صيانة وتركيب نشطة',quoteBtn:'⚡ قدّم عرض الخدمة',
    quoteItems:[
      {id:'q1',title:'طلب تركيب خط نقل — 3 محطات',from:'مصنع السدو للأثاث • Blind RFQ',ago:'منذ ساعتين',qty:'مشروع كامل',urgent:false,meta:'دفع آجل مقبول • استلام على البوابة'},
      {id:'q2',title:'صيانة دورية — 4 مضخات غاطسة',from:'مصنع النور • Opt-In',ago:'منذ 5 ساعات',qty:'عقد شهري',urgent:false,meta:'تقرير فني بعد كل زيارة'},
      {id:'q3',title:'🚨 طوارئ — لوحة كهرباء محروقة',from:'مصنع الدلتا • Blind RFQ',ago:'منذ 20 دقيقة',qty:'زيارة فورية',urgent:true,meta:'خط إنتاج واقف — أولوية قصوى'},
    ],
    moreTitle:'⚙️ إعدادات شركة الصيانة',moreSub:'الملف التجاري • اعتمادات الفنيين • العقود • المدفوعات',company:'نبض للصيانة والتشغيل',team:[['م. كريم سامي','مدير عمليات — كامل الصلاحيات','owner'],['م. سارة أحمد','منسقة فنيين','sales'],['م. هاني مصطفى','مشرف جودة','stock']]
  },
  freelance:{
    key:'freelance',icon:'🧑‍🔧',label:'فردي حر',
    nav:{home:'لوحة العمل',leads:'فرص فورية',tracking:'التتبع',cycles:'الدورات',store:'ملفي المهني',quotes:'بلاغاتي',more:'المزيد'},
    hero:{badge:'🧑‍🔧 بوابة المورد — فني / مهندس مستقل',line1:'دخل هذا الأسبوع',line2:'من 7 بلاغات — 82% من المستهدف',meta:['🎯 بلاغات قريبة منك','📈 +15% عن الأسبوع الماضي','✅ تقييم 4.9★ من 120 عميل']},
    stats:[{icon:'🛠️',label:'بلاغات نشطة',value:'7',color:'var(--blue)',view:'store'},{icon:'💬',label:'عروض معلقة',value:'3',color:'var(--green)',view:'quotes'},{icon:'⏰',label:'زيارات اليوم',value:'2',color:'var(--amber)',view:'quotes'}],
    alerts:[{icon:'🚨',text:'عطل طارئ — لوحة تحكم Siemens في السخنة',view:'quotes'},{icon:'📩',text:'طلب فني كهرباء — العاشر من رمضان',view:'quotes'},{icon:'⭐',text:'عميل قيّمك 5★ — شكر خاص',view:'more'}],
    leadsTitle:'🎯 بلاغات فورية قريبة منك',leadsSub:'طلبات فنيين ومهندسين — تستجيب الآن',
    storeTitle:'🪪 ملفي المهني',storeSub:'مهاراتي وخدماتي وأسعاري',addLabel:'+ إضافة خدمة',uploadLabel:'📊 رفع شهادة',
    storeItems:[
      {id:'svc4',icon:'⚡',title:'فني كهرباء وتحكم PLC',sub:'Siemens / Allen-Bradley — طوارئ + صيانة',price:'من 1,200 ج.م/زيارة',tag:'فوري'},
      {id:'svc5',icon:'🔧',title:'ميكانيكا عامة',sub:'محابس، سيور، رولمان — ميداني',price:'من 800 ج.م/زيارة',tag:'فوري'},
      {id:'svc6',icon:'📐',title:'استشارات هندسية',sub:'مراجعة تصميم + تقارير جودة',price:'2,500 ج.م/ساعة',tag:'جدولة'},
    ],
    quotesTitle:'💬 بلاغاتي الواردة',quotesSub:'بلاغات فنيين ومهندسين',quoteBtn:'⚡ قدّم عرضك الآن',
    quoteItems:[
      {id:'q4',title:'بلاغ طارئ — VFD 5.5KW متوقف الخط',from:'مصنع الفردوس • Blind RFQ',ago:'منذ 15 دقيقة',qty:'زيارة فورية',urgent:true,meta:'خط إنتاج واقف — أولوية قصوى'},
      {id:'q5',title:'طلب فني كهرباء — فحص لوحة',from:'مصنع الدلتا • Opt-In',ago:'منذ ساعتين',qty:'فحص + تقرير',urgent:false,meta:'استلام على البوابة'},
      {id:'q6',title:'استشارة هندسية — كفاءة طاقة',from:'مجموعة دلتا • Opt-In',ago:'أمس',qty:'تقرير خلال 48 ساعة',urgent:false,meta:'دفع مقدم 50%'},
    ],
    moreTitle:'⚙️ إعدادات الحساب الشخصي',moreSub:'الملف المهني • التوثيق • التوفر • المدفوعات',company:'م. أحمد فني ميداني',team:[['م. أحمد','مالك الحساب — فني ميداني','owner']]
  },
  shipping:{
    key:'shipping',icon:'🚚',label:'شركة شحن ولوجستكس',
    nav:[{id:'home',icon:'📊',label:'لوحة الأسطول'},{id:'leads',icon:'🎯',label:'طلبات النقل'},{id:'tracking',icon:'📡',label:'التتبع'},{id:'trips',icon:'🚚',label:'رحلاتي'},{id:'cycles',icon:'🔄',label:'الدورات'},{id:'more',icon:'⚙️',label:'المزيد'}],
    hero:{badge:'🚚 بوابة المورد — شركة شحن ولوجستكس',line1:'قيمة الرحلات المسندة',line2Expr:()=>`من ${myTrips().length} رحلة — ${myTrips().filter(t=>t.stage===4).length} مكتملة`,meta:['🎯 عقود نقل جديدة','✅ تأمين بضائع ساري','🚛 رخص نقل سارية']},
    stats:[{icon:'🚛',label:'رحلات نشطة',valueExpr:()=>String(myTrips().filter(t=>t.stage<4).length),color:'var(--blue)',view:'trips'},{icon:'💬',label:'عروض مفتوحة',valueExpr:()=>String(openShipLeads().length),color:'var(--green)',view:'quotes'},{icon:'✅',label:'رحلات مكتملة',valueExpr:()=>String(myTrips().filter(t=>t.stage===4).length),color:'var(--amber)',view:'trips'}],
    alerts:[{icon:'📩',text:'طلب نقل مواد خام — العاشر ⇄ السخنة',view:'quotes'},{icon:'🚚',text:'شحنة PO-3310 وصلت ميناء السخنة',view:'quotes'},{icon:'⭐',text:'تقييم 5★ على التزام المواعيد',view:'more'}],
    leadsTitle:'🎯 طلبات النقل الواردة',leadsSub:'شحنات من وإلى العاشر والسخنة — محمية الهوية',
    storeTitle:'🚛 خدمات النقل',storeSub:'أنواع المركبات والمسارات',addLabel:'+ إضافة مسار',uploadLabel:'📊 رفع جدول الأسعار',
    storeItems:[
      {id:'svc7',icon:'🚚',title:'نقل مواد خام — العاشر ⇄ السخنة',sub:'شاحنات 10–18 طن — يومي',price:'من 4,500 ج.م/رحلة',tag:'يومي'},
      {id:'svc8',icon:'🚢',title:'حاويات 20/40 قدم',sub:'تحميل + تخليص + تأمين',price:'يُسعّر حسب الحمولة',tag:'بحري'},
      {id:'svc9',icon:'🚗',title:'توصيل سريع داخل العاشر',sub:'فانات + موتوسيكلات — SAME DAY',price:'من 350 ج.م',tag:'محلي'},
    ],
    quotesTitle:'💬 عروض الشحن الواردة',quotesSub:'طلبات نقل نشطة',quoteBtn:'⚡ قدّم عرض الشحن',
    quoteItems:[
      {id:'q7',title:'طلب نقل مواد خام — 6 شاحنات',from:'شركة صفا للتوريدات • Blind RFQ',ago:'منذ ساعة',qty:'العاشر ⇄ السخنة',urgent:false,meta:'تأمين بضائع مشمول'},
      {id:'q8',title:'حاوية 40 قدم — تصدير',from:'مصنع الدلتا • Opt-In',ago:'منذ 4 ساعات',qty:'ميناء السخنة ⇄ الإسكندرية',urgent:false,meta:'VGM + تخليص جمركي'},
      {id:'q9',title:'🚨 طوارئ — نقل قطعة VFD متوقفة',from:'مصنع أورورا • Blind RFQ',ago:'منذ 10 دقائق',qty:'سيارة مغلقة — اليوم',urgent:true,meta:'خط إنتاج واقف — أولوية قصوى'},
    ],
    moreTitle:'⚙️ إعدادات شركة الشحن',moreSub:'الرخص • الأسطول • العقود • المدفوعات',company:'فاست لاين للوجستكس',team:[['م. ياسر','مدير لوجستكس — كامل الصلاحيات','owner'],['م. نور','منسقة أسطول','sales']]
  },
};
function supplierEnv(){
  const t=state.accountType||'';
  if(t.includes('توريدات'))return SUPPLIER_ENVS.supplies;
  if(t.includes('تركيبات'))return SUPPLIER_ENVS.install;
  if(t.includes('فردي'))return SUPPLIER_ENVS.freelance;
  if(t.includes('شحن'))return SUPPLIER_ENVS.shipping;
  return SUPPLIER_ENVS.supplies;
}
/* 🏁 منافسون محاكون — يقدّمون عروضاً منافسة بعد عرضك لاختبار المقارنة */
/*🏁 عروض منافسين — لا تُفحص إلا في بيئة العرض الداخلية */
function demoModeOn(){ return !!(state.settings&&state.settings.demoMode); }
const COMPETITORS={
  'توريدات':[
    {name:'مصر لتوريدات المصانع',factor:.94,eta:'خلال 24–48 ساعة',warranty:'12 شهر',rating:4.7},
    {name:'الشرقية للكيماويات الغذائية',factor:1.06,eta:'خلال 3–5 أيام',warranty:'6 أشهر',rating:4.6},
  ],
  'تركيبات':[
    {name:'تك خير للحلول الصناعية',factor:.92,eta:'بدء خلال 48 ساعة',warranty:'90 يوم',rating:4.8},
    {name:'رواد الصيانة المتقدمة',factor:1.05,eta:'جدولة أسبوعية',warranty:'6 أشهر',rating:4.5},
  ],
  'فردي':[
    {name:'فني أحمد محمود — مستقل',factor:.9,eta:'متاح خلال ساعتين',warranty:'30 يوم',rating:4.9},
    {name:'مهندسة سارة علي — جودة',factor:1.08,eta:'بموعد غداً',warranty:'90 يوم',rating:4.7},
  ],
  'شحن':[
    {name:'ترانس مينا للشحن',factor:.95,eta:'توصيل اليوم التالي',warranty:'تأمين مشمول',rating:4.8},
    {name:'ماستر لوجستكس',factor:1.04,eta:'خلال 48 ساعة',warranty:'تأمين + تتبع',rating:4.6},
  ],
};
const SUPPLIER_OFFERS = [
  {id:'o1', p:'p1', price:6850, qty:24, stock:'متوفر', cat:'أوتوميشن وPLC'},
  {id:'o2', p:'p2', price:9400, qty:8, stock:'متوفر', cat:'إنفرترات'},
  {id:'o3', p:'p3', price:145, qty:500, stock:'متوفر', cat:'رولمان بلي'},
  {id:'o4', p:'p5', price:4850, qty:15, stock:'متوفر', cat:'زيوت هيدروليك'},
];

const SERVICE_FEE = { tech: 3000, consult: 1500 };

/* ─── بلاغات الطوارئ — قسم الطلبات الفورية ─── */
const URG_TYPES=[
  {id:'parts',icon:'⚙️',title:'قطع غيار فورية',sub:'متوفرة الآن — اختر القطعة ونستدعي أقرب العروض'},
  {id:'tech',icon:'🔧',title:'طلب فني',sub:'فني ميداني — يتحرك أخضر بعد تأكيد وصول القطع'},
  {id:'eng',icon:'👨‍🔬',title:'طلب مهندس',sub:'استشاري متخصص يراجع المشكلة ويقدم خطة حل'},
];
const URG_SPECS={
  tech:[
    {id:'elec',label:'كهرباء وتحكم',subs:['PLC ومنطق','إنفرتر VFD','لوحة كهرباء','حساسات وقياس','كابلات وأحمال']},
    {id:'mech',label:'ميكانيكا',subs:['محابس وبخارية','سيور ومناولة','رولمان ونقل حركة','لحام وتصنيع']},
    {id:'food',label:'أغذية وsanitary',subs:['خطوط تعبئة','غلايات ومراجل','مضخات وفلترة','خراطيم وصمامات']},
  ],
  eng:[
    {id:'foodeng',label:'هندسة أغذية',subs:['جودة ومنحنيات','معالجة مياه','تغليف آمن']},
    {id:'energy',label:'طاقة وجودة',subs:['كفاءة طاقة','نظام جودة ISO','فحص مخبري']},
    {id:'auto',label:'أتمتة وتشغيل',subs:['SCADA وأجهزة قياس','صيانة وقائية','تحسين إنتاجية']},
  ],
};
const URG_VOICE={
  parts:'المحرك وقف فجأة بعد صوت طقطقة — ريحة احتراق خفيفة — على الأرجح فيشة أو بلية',
  tech:'الفرن بيقطع كل ربع ساعة — ليه مشكلة في السيرفو ولا الحساس — محتاج حد يجي يبص النهارده',
  eng:'عايز مراجعة لمنحنى التبريد اليومي — درجة حرارة المنتج بتزيد 4 درجات عن المعدل في المرحلة التانية',
};

/* مواصفات فنية لكل منتج */
/* 🏷️ أكواد GS1/EGS للمنتجات — الباركود الرسمي ورمزGS1 Egypt */
const PRODUCT_CODES={
  p1:{gtin:'6294001230018',egs:'EGS-1214C-2026-001'},
  p2:{gtin:'6294001230025',egs:'EGS-P2-2024-002'},
  p3:{gtin:'6294001230032',egs:'EGS-P3-2024-003'},
  p6:{gtin:'6294001230063',egs:'EGS-P6-2024-006'},
  p10:{gtin:'6294001230100',egs:'EGS-FLL6H-2026-010'},
};
/* ═══ محاور التصنيف المتعددة — نفس الكتالوج من 4 مداخل بدون تكرار بيانات ═══ */
const MACHINE_TREE={
  'خط تعبئة سوائل':['أوتوميشن وPLC','حساسات وقياس','إضافات غذائية'],
  'لوحات تحكم':['أوتوميشن وPLC','كهرباء'],
  'خطوط تغليف':['أوتوميشن وPLC','ميكانيكا ونقل حركة','عدد وقياس'],
  'صناعة الأغذية':['حساسات وقياس','زيوت وشحوم','أعلاف وتغذية'],
};
const AXES={
  eng:{label:'🧠 التخصص الهندسي',sub:'حسب التخصص — أوتوميشن، كهرباء، ميكانيكا…'},
  machine:{label:'🏭 نوع الماكينة',sub:'شجرة الآلات — تعبئة، تحكم، تغليف…'},
  sector:{label:'🏢 قطاع المصنع',sub:'ألبان، مشروبات، بتروكيماويات…'},
  partno:{label:'🏷️ الماركة / رقم القطعة',sub:'ابحث بالباركود أو Part No أو CAS — كل المسارات'},
};
const AXIS_OF={
  p1:{eng:'أوتوميشن وPLC',machine:'خط تعبئة سوائل',sector:'مشروبات'},
  p2:{eng:'إنفرترات ومحركات',machine:'خطوط تغليف',sector:'صناعات عامة'},
  p3:{eng:'ميكانيكا ونقل حركة',machine:'خطوط تغليف',sector:'أثاث'},
  p4:{eng:'حساسات وقياس',machine:'صناعة الأغذية',sector:'بتروكيماويات'},
  p5:{eng:'زيوت وشحوم',machine:'صناعة الأغذية',sector:'صناعات عامة'},
  p6:{eng:'عدد وقياس',machine:'لوحات تحكم',sector:'بتروكيماويات'},
  p7:{eng:'إضافات غذائية',machine:'خط تعبئة سوائل',sector:'ألبان وأغذية'},
  p8:{eng:'أعلاف وتغذية',machine:'صناعة الأغذية',sector:'ألبان وأغذية'},
  p9:{eng:'التغليف',machine:'خطوط تغليف',sector:'تعبئة وتغليف'},
  p10:{eng:'خطوط تعبئة',machine:'خط تعبئة سوائل',sector:'مشروبات'},
  p11:{eng:'أوتوميشن وPLC',machine:'لوحات تحكم',sector:'ألبان وأغذية'},
  p12:{eng:'أوتوميشن وPLC',machine:'لوحات تحكم',sector:'صناعات عامة'},
  p13:{eng:'أوتوميشن وPLC',machine:'لوحات تحكم',sector:'بتروكيماويات'},
};
const SECTOR_LIST=['ألبان وأغذية','مشروبات','بتروكيماويات','تعبئة وتغليف','أثاث','صناعات عامة'];
const TRACK_LABEL={parts:'⚙️ قطع غيار',mro:'🧰 MRO',raw:'🧪 خامات',machines:'🏭 ماكينات'};
const SPECS = {
  p1:[['النوع','PLC مدمجController'],['المداخل','14 DI رقمية'],['المخارج','10 DO ترانزستور'],['الذاكرة','100 KB Work Memory'],['الجهد','24VDC'],['الشهادة','CE / IEC 61131-3']],
  p2:[['القدرة','18.5 kW / 38 A'],['الجهد','380–480 VAC 3φ'],['التردد','0–500 Hz'],['الحماية','IP21'],['الواجهة','Modbus RTU (خيارات إضافية)'],['الحالة','⚠️ تحتاج تثبيت من نشرة ABB']],
  p3:[['الأبعاد','25 × 52 × 15 mm'],['الختم','2RS محكم'],['الخلوص','CN — يُثبت من بيانات المصنع'],['المادة','AISI 52100'],['العلامة','تُثبت من العبوة والفاتورة'],['الحالة','⚠️ لا تُقارن بشهادة NSF']],
  p4:[['نوع الحساس','PT100 Class A'],['المدى','0–200°C'],['القطر','6 mm'],['الطول','150 mm'],['الجلبة','ستانلس 316'],['الخروج','4–20 mA / RTD']],
  p5:[['اللزوجة','ISO VG 46'],['العبوة','برميل 200 لتر'],['المعيار','DIN 51524-2 / ASTM D4304'],['الاستخدام','هيدروليك صناعي'],['الشهادة','COA + MSDS'],['العلامة','Total / Mobil']],
  p6:[['الدقة','640×512 px'],['الحساسية','≤50 mK'],['المدى الحراري','-20 إلى 550°C'],['البطارية','4 ساعات'],['التخزين','64 GB'],['الشهادة','CE / ISO 9001']],
  p7:[['الرمز','E330 / INS 330'],['المادة','Citric Acid Monohydrate'],['CAS','5949-29-1 (لامائي 77-92-9)'],['العبوة','شيكارة 25 كجم'],['المستندات','COA للتشغيلة + SDS'],['الصلاحية','حسب التشغيلة — لا تُفترض']],
  p8:[['التركيب','فيتامينات + معادن + أحماض أمينية'],['الدرجة','Feed Grade'],['العبوة','شيكارة 25 كجم'],['المواصفة','NRC Poultry'],['الشهادة','COA معملية'],['الصلاحية','18 شهر']],
  p9:[['الأبعاد','40×30×25 سم'],['السماكة','B-Flute 3 طبقات'],['اللون','أبيض / حتى لونين'],['الحد الأدنى','500 قطعة'],['الخامة','كرافت 120 gsm'],['الشهادة','FSC / ISO 9001']],
  p10:[['الإنتاجية','6000 زجاجة/ساعة'],['الرؤوس','6 محطات ستانلس 304'],['التحكم','PLC + HMI 10"'],['الكهرباء','380V 3-phase'],['الشهادة','CE + FAT/SAT'],['التركيب','شامل — تسليم مفتاح']],
  p11:[['النوع','PLC مدمج 24DI/16DO'],['المداخل','24 DI رقمية'],['المخارج','16 DO ترانزستور'],['الذاكرة','20 KB Work Memory'],['الاتصال','Ethernet + RS-232'],['الشهادة','CE / UL']],
  p12:[['النوع','PLC مدمج 16DI/16DO'],['المداخل','16 DI'],['المخارج','16 DO ريليه'],['الذاكرة','128 KB'],['الاتصال','RS-485 / Ethernet'],['الشهادة','CE']],
  p13:[['رقم الصنف','6ES7 214-1BG40-0XB0'],['النوع','PLC مدمج AC/DC/RLY'],['المداخل','14 DI — 24VDC'],['المخارج','10 DO ريليه'],['التغذية','120/240 VAC'],['الذاكرة','100 KB Work Memory']],
};

/* ملف كل مورد: حالة القطعة + سرعة الرد + عدد العمليات */
const SUPPLIER_META = {
  s1:{cond:'أصلي جديد',condColor:'b-green',resp:'رد خلال 15 دقيقة',jobs:320,type:'وكيل معتمد'},
  s2:{cond:'أصلي جديد',condColor:'b-green',resp:'رد خلال ساعة',jobs:210,type:'موزع موثق'},
  s3:{cond:'مستورد موازٍ — أصلية',condColor:'b-blue',resp:'رد خلال 4 ساعات',jobs:95,type:'مستورد موازٍ'},
  s4:{cond:'أصلي جديد',condColor:'b-green',resp:'رد خلال 30 دقيقة',jobs:150,type:'وكيل معتمد'},
  s5:{cond:'مصنّع محلي — جديد',condColor:'b-eta',resp:'فوري',jobs:480,type:'مصنع محلي'},
  s6:{cond:'أصلي جديد',condColor:'b-green',resp:'رد خلال ساعتين',jobs:88,type:'موزع موثق'},
  s7:{cond:'أصلي — برميل مختوم',condColor:'b-eta',resp:'رد خلال ساعة',jobs:140,type:'وكيل معتمد'},
  s8:{cond:'أصلي جديد',condColor:'b-green',resp:'رد خلال 3 ساعات',jobs:60,type:'موزع موثق'},
  s9:{cond:'درجة غذائية — COA',condColor:'b-eta',resp:'رد خلال ساعتين',jobs:200,type:'وكيل معتمد'},
  s10:{cond:'مصنّع محلي — COA',condColor:'b-eta',resp:'رد خلال 4 ساعات',jobs:110,type:'مصنع محلي'},
  s11:{cond:'مصنّع محلي — جديد',condColor:'b-eta',resp:'رد خلال يوم',jobs:260,type:'مصنع محلي'},
  s12:{cond:'مصنّع — توريد وتركيب',condColor:'b-blue',resp:'رد خلال يوم عمل',jobs:45,type:'مصنع محلي'},
  s13:{cond:'أصلي جديد',condColor:'b-green',resp:'رد خلال ساعة',jobs:170,type:'وكيل معتمد'},
  s14:{cond:'أصلي جديد',condColor:'b-green',resp:'رد خلال ساعتين',jobs:95,type:'موزع موثق'},
  s15:{cond:'مستورد موازٍ — أصلية',condColor:'b-blue',resp:'رد خلال 4 ساعات',jobs:70,type:'مستورد موازٍ'},
  s16:{cond:'أصلي جديد',condColor:'b-green',resp:'رد خلال ساعة',jobs:120,type:'موزع موثق'},
};

/* ─── توسيع السوق: عروض متعددة من موردين لكل منتج ─── */
const MKT_NAMES=[
  'القلعة للتوريدات الصناعية','المتحدة لأنظمة التحكم الآلي','المنصورة للتجارة','إينوفا للتوريدات الفنية',
  'النبع للتوريدات','سيتي مارت للصناعات','ألفا تك للتوريدات','الرواد التجارية',
  'بيك تك للتوريدات','الدلتا المتحدة للمكونات','إيجي مارت للصناعات','الساحل للتوريدات',
];
const MKT_BADGES=['وكيل معتمد','موزع موثق','مصنع محلي','مستورد موازٍ','تاجر جملة'];
const MKT_CONDS=[
  ['أصلي جديد','b-green'],['أصلي جديد','b-green'],['مستورد موازٍ — أصلية','b-blue'],
  ['مصنّع محلي — جديد','b-eta'],['جهاز مجدد — مفحوص 12 نقطة','b-amber'],
  ['قطعة مكافئة معتمدة','b-navy'],['أصلي مستعمل — بحالة ممتازة','b-gray'],
];
const MKT_RESP=['رد خلال 10 دقائق','رد خلال 30 دقيقة','رد خلال ساعة','رد خلال 4 ساعات','رد خلال يوم عمل'];
const MKT_ORIGINS=['ألمانيا','إيطاليا','الصين','تركيا','اليابان','كوريا','فرنسا','أمريكا','تايوان','الهند','بولندا','مصر'];
const COND_INFO={new:['🆕','جديد'],refurb:['♻️','مجدد'],equiv:['≈','مكافئ'],used:['🟡','مستعمل']};
const condTypeOf=s=>(SUPPLIER_META[s.id]||{}).condType||'new';
function condOf(s){return COND_INFO[condTypeOf(s)];}
function ensureMarketOffers(p){
  if(p._mkt)return; p._mkt=true;
  const base=Math.min(...p.suppliers.map(s=>s.price));
  const h0=[...p.id].reduce((a,c)=>a+c.charCodeAt(0),0);
  for(let i=0;i<9;i++){
    const h=(h0+i*37)%89;
    const sid='g_'+p.id+'_'+i;
    const price=Math.max(1,Math.round(base*(0.88+(h%28)/100)));
    p.suppliers.push({
      id:sid,name:MKT_NAMES[(h0+i*5)%MKT_NAMES.length],badge:MKT_BADGES[h%MKT_BADGES.length],
      price,vat:h%3===0,stock:['متوفر','متوفر','متوفر','توريد بالطلب','مخزون محدود'][h%5],
      dist:Math.round((1+(h*7)%190))/10,warranty:[0,90,180,365,730][h%5],
      eta:[0,1,2,3,5,7,10][h%7],rating:Math.round((38+(h%12)))/10,origin:MKT_ORIGINS[(h0+i*3)%MKT_ORIGINS.length],
      tiers:[[1,price],[5,Math.round(price*0.96)],[20,Math.round(price*0.92)]],
    });
    const c=MKT_CONDS[h%MKT_CONDS.length];
    const condTypes=['new','new','new','new','refurb','equiv','used'];
    SUPPLIER_META[sid]={cond:c[0],condColor:c[1],condType:condTypes[h%condTypes.length],resp:MKT_RESP[h%MKT_RESP.length],jobs:20+(h*13)%400,type:MKT_BADGES[h%MKT_BADGES.length]};
  }
}

/* ───────────── STATE ───────────── */
const state = {
  role:null, view:'home', browseType:null, accountType:null, userAddress:null, regAddress:null, user:null,
  track:'parts', cat:'كل القطع', query:'', browseAxis:null, axisVal:null, searchAll:false,
  cart:[], shipChoice:'consolidated',
  selectedProduct:null,
  attachments:{tech:false, consult:false},
  urgent:null, savedLeads:new Set(),
  cmp:{sort:'best',cond:'all',origin:'all',stock:'all',selected:[],expanded:false},
  settings:{whatsapp:true, offline:false, dark:false, demoMode:true, whEnabled:false},
  userAwardedLead:null,
  lang:'ar',
  urgentFlow:{type:null,spec:null,sub:null,part:null,desc:'',ptrack:'parts',pcat:'كل القطع',photos:[]},
  quoteDraft:{}, chatLog:{},
};

/* ───────────── HELPERS ───────────── */
const $ = s=>document.querySelector(s);
const fmt = n=>n.toLocaleString('en-US')+' ج.م';
const egp = n=>n.toLocaleString('en-US');
const esc = s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');

function toast(msg,type='ok'){
  const el=document.createElement('div');
  el.className='toast '+type;
  el.innerHTML=(type==='ok'?'✅':type==='warn'?'⚠️':'ℹ️')+' '+msg;
  $('#toastRoot').appendChild(el);
  setTimeout(()=>el.remove(),3200);
}
function productById(id){return PRODUCTS.find(p=>p.id===id);}
function supplierOf(p,sid){return p.suppliers.find(s=>s.id===sid);}
function priceFor(p,sid,qty){
  const s=supplierOf(p,sid); if(!s) return p.suppliers[0].price;
  let best=s.price; const t=[...s.tiers].sort((a,b)=>b[0]-a[0]);
  for(const[m,pr]of t){if(qty>=m){best=pr;break}}
  return best;
}
function lineTotal(item){return priceFor(productById(item.productId),item.supplierId,item.qty)*item.qty;}
/* 🧮 سعر البند قبل الضريبة — أساس مقارنة موحّد */
function lineNet(item){
  const p=productById(item.productId),su=supplierOf(p,item.supplierId);
  const gross=priceFor(p,item.supplierId,item.qty);
  return (su&&su.vat?gross/(1+VAT):gross)*item.qty;
}
function lineVat(item){
  const p=productById(item.productId),su=supplierOf(p,item.supplierId);
  if(!su||!su.vat)return 0;
  return lineTotal(item)-lineNet(item);
}
function cartSubtotal(){return state.cart.reduce((a,i)=>a+lineTotal(i),0);}
function cartServices(){
  let t=0;
  if(state.attachments.tech)t+=SERVICE_FEE.tech;
  if(state.attachments.consult)t+=SERVICE_FEE.consult;
  return t;
}
function grandTotal(){return cartSubtotal()+cartServices();}
/* 💰 حسابات ضريبية صحيحة: VAT 14% فقط على البنود غير الشاملة + المنبع حسب نوع البند (سلعي 1% / مقاولات 3% / استشارات 5%) */
/* 💰 فاتورة موحدة — VAT 14% على غير الشامل + الخدمات | منبع: 1% سلعي / 3% مقاولات / 5% استشارات */
function cartVatParts(){
  let vatBase=0,vIncl=0; // vatBase = خاضع للضريبة | vIncl = مشمول مسبقاً
  state.cart.forEach(i=>{
    const p=productById(i.productId),s=supplierOf(p,i.supplierId);
    const line=lineTotal(i);
    if(s&&s.vat)vIncl+=line;else vatBase+=line;
  });
  const svc=cartServices();
  return {vatBase,vIncl,svc,vat:vatBase*VAT+svc*VAT,incl:vIncl};
}
function invoiceCalc(shipCost=0){
  /* 🧾 أساس موحّد: صافي قبل الضريبة لكل بند + ض.ق.م 14% + الخدمات.
     الاستقطاع من المنبع لا يُخصم تلقائياً — يحتاج إعداداً ضريبياً معتمداً. */
  const sub=state.cart.reduce((a,i)=>a+lineNet(i),0);
  const svc=cartServices();
  const vp=cartVatParts();
  const vat=(sub+svc)*VAT;
  const whOn=!!state.settings.whEnabled;
  const whTots={
    goods:whOn?sub*0.01:0,
    install:whOn?(state.attachments.tech?SERVICE_FEE.tech:0)*0.03:0,
    consult:whOn?(state.attachments.consult?SERVICE_FEE.consult:0)*0.05:0,
  };
  const wh=whTots.goods+whTots.install+whTots.consult;
  return {sub,svc,vat,vIncl:vp.incl,whTots,wh,ship:shipCost,total:sub+svc+vat-wh+shipCost,whOn};
}
function uniqueSupplierCount(){
  return new Set(state.cart.map(i=>supplierOf(productById(i.productId),i.supplierId)?.name)).size;
}
function shippingOptions(){
  const sub=grandTotal();
  const suppliers=uniqueSupplierCount()||1;
  return [
    {id:'consolidated',icon:'📦',title:'تجميع ذكي عبر 3PL',sub:'دمج طرود الموردين في شحنة واحدة لبوابة المصنع — وفر حتى 60% من النولون',eta:'وصول خلال 48–72 ساعة',cost:sub>0?Math.max(350,suppliers*180):0,tag:'الأوفر'},
    {id:'direct',icon:'🚚',title:'شحن مباشر من الموردين',sub:'كل مورد يشحن مباشرة لبوابتك — أسرع لكن نولون منفصل',eta:'وصول خلال 24–48 ساعة',cost:sub>0?suppliers*450:0,tag:null},
    {id:'pickup',icon:'🏃',title:'استلام ذاتي من المورد',sub:'تستلم بنفسك بكود OTP — صفر تكلفة شحن إذا المورد قريب',eta:'اليوم',cost:0,tag:'مجاني'},
  ];
}

/* ─── Backend sim — قاعدة بيانات محلية مشتركة بين البوابات ─── */
/* ═══ قاعدة البيانات — ix_db_v2 مع ترحيل من v1 ═══ */
const DB_KEY='ix_db_v2',DB_KEY_OLD='ix_db_v1';
function seedDB(){
  return {
    leads:JSON.parse(JSON.stringify(SUPPLIER_LEADS)).map(l=>({...l,status:'new'})),
    rfqs:JSON.parse(JSON.stringify(RFQS)),
    orders:JSON.parse(JSON.stringify(ORDERS)),
    quotes:[],
    notifications:[],
  };
}
let DB;
function loadDB(){
  try{const raw=localStorage.getItem(DB_KEY);if(raw){const d=JSON.parse(raw);if(d&&d.leads)return d;}}catch(e){}
  // ترحيل من ix_db_v1 — يحافظ على بيانات المستخدم القديمة
  try{const old=localStorage.getItem(DB_KEY_OLD);if(old){const d=JSON.parse(old);if(d&&d.leads){saveDBAfter(d);return d;}}}catch(e){}
  return seedDB();
}
function saveDBAfter(d){try{localStorage.setItem(DB_KEY,JSON.stringify(d));}catch(e){}}
DB=loadDB();
// ═══ مزامنة التعريفات مع البيانات المحفوظة — تحديث كل الكيانات بدون مسح حالة المستخدم ═══
// leads/rfqs/orders: حقول التعريف (req, need, meta...) تتحدث، وحالة المستخدم (status/step/saved) تُحفظ
function mergeSeed(dbArr,seedArr){
  seedArr.forEach(s=>{const d=dbArr.find(x=>x.id===s.id);if(d)Object.assign(d,{...s,...d});
    /* حقول الملكية تُثبت دائماً من المصدر — لا تُستبدل بحالة محفوظة قديمة */
    if(d)['buyerOrg','sellerOrg','assignedTo'].forEach(k=>{if(s[k]!==undefined)d[k]=s[k];});
  });
}
mergeSeed(DB.leads,SUPPLIER_LEADS);
mergeSeed(DB.rfqs,RFQS);
mergeSeed(DB.orders,ORDERS);
// تنظيف إشعارات قديمة بدون target — كانت تظهر للجميع خطأً
DB.notifications=(DB.notifications||[]).filter(n=>n.target);
// ترحيل لمرة واحدة: مسح الإشعارات المستهدفة القديمة (تسربت بين الأدوار) — تُبنى من جديد بالاستهداف الصحيح
if(!localStorage.getItem('ix_nclean')){DB.notifications=DB.notifications.filter(n=>n.target==='all'&&!n.who);try{localStorage.setItem('ix_nclean','1');saveDB();}catch(e){}}
// ═══ رجعي: أي طلب شراء بدون طلب شحن — يتولد lead + إشعار للناقلين (طلبات قديمة قبل الميزة) ═══
DB.orders=DB.orders.filter(o=>!o.serviceOrder||(o.tech&&o.tech.company)); // تنظيف: أمر خدمة بلا جهة مسندة
DB.leads=DB.leads.filter(l=>!(l.id.startsWith('sl-')&&(DB.orders.find(o=>o.serviceOrder&&('sl-'+o.id)===l.id)||DB.orders.find(o=>o.serviceOrder&&l.id==='sl-'+o.id.split(',')[0]))));
DB.orders.forEach(o=>{
  if(o.id&&!o.serviceOrder&&!DB.leads.find(l=>l.id==='sl-'+o.id)){
    const its=(o.items||[]).map(i=>typeof i==='string'?i:(i.name||'')).filter(Boolean);
    DB.leads.unshift({id:'sl-'+o.id,name:'مصنع',badge:'optin',sector:'طلبات شحن',region:'العاشر',match:'طلب شحن — '+o.title,note:'من طلب شراء '+o.id+' — قدّم عرض النقل',need:'شحن',saved:false,req:{qty:its.slice(0,3).join(' + '),cargo:'بضاعة صناعية — تغليف قياسي',pickup:'العاشر من رمضان — المنطقة الصناعية',drop:'عنوان التسليم — حسب أمر الشراء',neededBy:'خلال 48–72 ساعة',payment:'مستحق عند التسليم',special:'تأكيد الوصول برمز OTP'}});
    notify('supplier:شحن','🚚','طلب شحن — أمر شراء قائم',o.id+' — '+o.title+' — قدّم عرض النقل','leads');
  }
});
saveDB();
/* ربط الإشعارات القديمة بمستنداتها + نسبت الرحلة إلى مصنعها (مرة واحدة) */
if(!localStorage.getItem('ix_nref_v2')){
  try{
    /* رحلة تجارية بلا أمر شراء: تُنسب لصاحب التسليم في نصها */
    (DB.trips||[]).forEach(t=>{
      if(t.buyerOrg)return;
      const o=(DB.orders||[]).find(x=>x.id===t.orderId)||(DB.orders||[]).find(x=>x.groupId&&x.groupId===t.groupId);
      t.buyerOrg=o?o.buyerOrg:String(t.drop||'').replace(/^بوابة\s*/,'').split('—')[0].trim();
    });
    (DB.notifications||[]).forEach(n=>{
      const m=String(n.title+' '+n.sub).match(/(TRP-\d+|PO-[A-Za-z0-9-]+)/);
      if(!m)return;
      n.ref=m[1].startsWith('TRP-')?{kind:'trip',id:m[1]}:{kind:'order',id:m[1]};
      /* إشعار قديم موجّه للمصنع بلا مستند صالح: يُسحب بدل أن يظهر بلا وجهة */
      if(!n.ref)return;
    });
    saveDB();localStorage.setItem('ix_nref_v2','1');
  }catch(e){}
}
/* إلحاق بيانات الشحن بأوامر الجلسات السابقة (مرة واحدة) */
if(!localStorage.getItem('ix_ship_v1')){
  try{
    [['PO-2481','فاست لاين للنقل',640,'شاحنة 10 طن','48–72 ساعة','أ/ طارق صابر','قائد شاحنة','0106 445 2211','01064452211','ط س م 7712','شاحنة 10 طن',4.8],
     ['PO-2470','ترانس مينا للشحن',1250,'مقطورة 18 طن','24 ساعة','أ/ ياسر ناصر','مشرف تشغيل','0122 331 8890','01223318890','م ن ا 5120','مقطورة 18 طن',4.6]]
    .forEach(([id,sup,price,veh,eta,nm,role,phone,wa,plate,vh,rating])=>{
      const o=(DB.orders||[]).find(x=>x.id===id);
      if(o&&!o.shipping)o.shipping={supplier:sup,price,vehicle:veh,eta,status:'won',time:'أمس',courier:{name:nm,role,phone,wa,plate,vehicle:vh,rating}};
    });
    saveDB();localStorage.setItem('ix_ship_v1','1');
  }catch(e){}
}
/* ═══ طلب شحن تلقائي — يتحول لـ lead حقيقي need:'شحن' يظهر في رادار الناقلين بفورم عرض كامل ═══ */
function pushShippingLead(orderId,title,items){
  /* 📍 نقطة التحميل = مخزن/مركز المورد، والتسليم = بوابة المصنع.
     السابق كان يضع عنوان المشتري كنقطة تحميل — يُرسل الناقل للطرف الخطأ */
  const dropAddr=state.userAddress?state.userAddress.label:'العاشر من رمضان — بوابة المصنع';
  const sellerPickups=[...new Set((DB.orders||[]).filter(o=>String(o.id).split(',').some(x=>orderId.includes(x))&&o.sellerOrg).map(o=>'مخزن '+o.sellerOrg))];
  DB.leads.unshift({
    id:'sl-'+orderId.slice(0,14),name:state.user?state.user.co:'مصنع',badge:'optin',sector:'طلبات شحن',region:'العاشر من رمضان',
    match:'طلب شحن — '+title,note:'من طلب شراء '+orderId+' — قدّم عرض النقل',need:'شحن',saved:false,
    req:{qty:items.slice(0,3).join(' + ')+(items.length>3?' +'+(items.length-3):''),
      cargo:'بضاعة صناعية — تغليف قياسي',
      pickup:(sellerPickups.length?sellerPickups.join(' ⇢ '):'مخزن المورد')+' — تحميل من المصدر',
      drop:dropAddr+' — بوابة المصنع',
      neededBy:'نافذة زمنية تُتفق قبل التحميل',payment:'مستحق عند التسليم — بعد مطابقة مستندات الشحنة',
      special:'بيانات مطلوبة للتسعير: عدد الطرود/المنصات، الوزن والأبعاد، قابلية الرص، خطورة/حرارة، معدات التحميل، تأمين وقيمة معلنة، مسؤولية الانتظار. OTP دليل مساعد فقط.'}
  });
  saveDB();
}
function saveDB(){try{localStorage.setItem(DB_KEY,JSON.stringify(DB));}catch(e){}}
function notify(target,icon,text,sub='',link='',who='',ref=null){
  /* ref = {kind:'order'|'trip'|'tech', id} — يفتح الإشعار على المستند والتايم لاين مباشرةً */
  if(!ref){
    const m=String(text+' '+sub).match(/(TRP-\d+|PO-[A-Za-z0-9-]+)/);
    if(m&&m[1].startsWith('TRP-'))ref={kind:'trip',id:m[1]};
    else if(m&&m[1].startsWith('PO-'))ref={kind:'order',id:m[1]};
  }
  DB.notifications.unshift({icon,title:text,sub,time:'الآن',unread:true,target,link,who,ref});
  saveDB();
}
/* ═══ فتح وجهة الإشعار: المستند + التايم لاين الخاص بالطرف ═══ */
function openRef(ref){
  if(!ref||!ref.id)return null;
  const id=ref.id;
  if(ref.kind==='trip'){
    const t=(DB.trips||[]).find(x=>x.id===id);
    /* المصنع لا يفتح شاشة الناقل — يفتح أمر الشراء على بطاقة التتبع، ومعها سجل الرحلة كاملاً */
    if(t&&state.role==='factory'){
      const o=(DB.orders||[]).find(x=>x.id===t.orderId)||DB.orders.find(x=>x.groupId&&x.groupId===t.groupId);
      if(o&&myOrders().includes(o)){closeSheet();sheetOrderDetail(o,{focus:true});return true;}
    }
    if(t&&t.supplier===myOrg()){sheetTrip(t.id);return true;}
    const o=DB.orders.find(o=>o.id===t?.orderId||o.groupId===t?.groupId);
    if(o){closeSheet();sheetOrderDetail(o);return true;}
    return null;
  }
  if(ref.kind==='shop'){sheetShippingRequest(id);return true;}
  const o=(DB.orders||[]).find(x=>x.id===id);
  if(o){
    const mine=myOrders().includes(o)||(o.tech&&myTechOrders().includes(o));
    if(!mine){toast('🔒 هذا المستند يخص جهة أخرى — لا يظهر لك','warn');return null;}
    closeSheet();sheetOrderDetail(o);return true;
  }
  const tr=(DB.trips||[]).find(x=>x.id===id||x.quoteId===id);
  if(tr){sheetTrip(tr.id);return true;}
  return null;
}
function notifsForMe(){
  const role=state.role,at=state.accountType||'',co=myOrg();
  return DB.notifications.filter(n=>{
    if(n.target&&n.target.startsWith('tech:')){ /* إشعار يخص أمر عمل بعينه */
      const oid=n.target.split(':')[1];const o=(DB.orders||[]).find(o=>o.id===oid);
      if(!o||!o.tech)return false;
      return role==='factory'?o.buyerOrg===co:(o.tech.company===co||o.sellerOrg===co);
    }
    if(n.target&&n.target.startsWith('trips')) return myRoleKey()==='supplier.ops'&&myTrips().length>0;
    if(n.who)return co===n.who;
    if(!n.target||n.target==='all')return true;
    if(n.target==='factory'){
      if(role!=='factory')return false;
      /* إشعار مرتبط بشحنة: للمصنع المشتري صاحب الشحنة فقط، لا كل المصانع */
      const rid=(n.ref&&n.ref.id)||'';
      if(n.ref&&n.ref.kind==='trip'){
        const rt=(DB.trips||[]).find(x=>x.id===rid);
        if(!rt)return false;
        const ro=(DB.orders||[]).find(x=>x.id===rt.orderId)||(DB.orders||[]).find(x=>x.groupId&&x.groupId===rt.groupId);
        const buyer=rt.buyerOrg||(ro&&ro.buyerOrg)||'';
        return !!buyer&&buyer===co;
      }
      const om=String(n.title+' '+n.sub).match(/PO-[A-Za-z0-9-]+/);
      if(om){const oo=(DB.orders||[]).find(x=>x.id===om[0]);if(oo)return oo.buyerOrg===co;}
      return true;
    }
    if(n.target==='supplier')return role==='supplier';
    if(n.target==='supplier:شحن')return role==='supplier'&&(at.includes('شحن')||supplierEnv().key==='shipping');
    if(n.target.startsWith('supplier:'))return role==='supplier'&&(at.includes(n.target.split(':')[1])||supplierEnv().key==='install'&&n.target.includes('تركيب')||supplierEnv().key==='supplies'&&n.target.includes('توريد'));
    return true;
  }).slice(0,40);
}
function dbLeadById(id){return DB.leads.find(l=>l.id===id);}
function dbRfqById(id){return DB.rfqs.find(r=>r.id===id);}

/* ═══════════ PERMISSIONS ═══════════
   سياسة افتراضها المنع:
   كل إجراء حساس يُفحص بالدور + نوع الجهة + العلاقة بالمستند قبل تنفيذه. */
const PERMS={
  'factory.owner':['*'],
  'factory.buyer':['order.read','order.approve','cart.edit','rfq.create','quote.award','ship.award','product.read','doctor.simulate'],
  'factory.storekeeper':['order.read','receipt.confirm'],
  'factory.tech':['order.read','order.advance.tech'],
  'supplier.sales':['lead.read','quote.create','quote.read.own','order.read.own','order.advance.own'],
  'supplier.ops':['lead.read','quote.create','quote.read.own','order.read.own','order.advance.own','shipment.assign'],
  'supplier.driver':['trip.read.own','proof.submit'],
};
const ROLE_LABEL={'factory.owner':'مالك المصنع','factory.buyer':'مسؤول مشتريات','factory.storekeeper':'أمين مخزن','factory.tech':'مهندس صيانة',
  'supplier.sales':'مبيعات المورد','supplier.ops':'عمليات المورد','supplier.driver':'سائق / مندوب'};
function myRoleKey(){
  if(!state.role) return null;
  const r=state.role==='factory'?'factory':'supplier';
  const title=(state.user&&state.user.title)||'';
  if(r==='factory'){
    if(/مخزن|بوابة/.test(title))return 'factory.storekeeper';
    if(/صيانة/.test(title))return 'factory.tech';
    if(/مدير/.test(title)&&!/مشتريات/.test(title))return 'factory.owner';
    return /مدير المشتريات|مالك/.test(title)?'factory.owner':'factory.buyer';
  }
  return /سائق|مندوب|دليفري|توصيل/.test(title)?'supplier.driver':/عمليات|لوجست|فرع|فني/.test(title)?'supplier.ops':'supplier.sales';
}
function isPlatformAdmin(){ return !!(state.user&&state.user.platformAdmin); }
function can(perm){
  const k=myRoleKey();
  if(!k) return false;
  const list=PERMS[k]||[];
  return list.includes('*')||list.includes(perm);
}
/* حارس الإجراءات الحساسة — يمنع التنفيذ ويشرح السبب بدلاً من الإخفاء الصامت */
function requirePerm(perm,msg){
  if(can(perm)) return true;
  toast('🔒 '+(msg||'صلاحيتك الحالية لا تسمح بهذا الإجراء')+' — الدور: '+(ROLE_LABEL[myRoleKey()]||'غير محدد'),'warn');
  return false;
}
/* ═══ عزل المستندات بالعلاقة ═══ */
/* كل طرف يرى التايم لاين الذي يخصه فقط */
function canSeeTimeline(kind){ /* kind: 'ship' | 'tech' */
  if(kind==='ship') return state.role==='factory'||['supplier.ops','supplier.driver','supplier.sales'].includes(myRoleKey());
  return state.role==='factory'||myRoleKey()==='supplier.ops'||myRoleKey()==='factory.tech';
}
function myOrg(){ return state.role==='factory' ? (state.user?state.user.co:'مصنع الدلتا للصناعات الغذائية') : (state.user?state.user.co:supplierEnv().company); }
function myOrders(){
  const org=myOrg();
  if(state.role==='factory') return DB.orders.filter(o=>o.buyerOrg===org);
  /* المورد يرى فقط ما أُسند إليه صراحةً — لا الطلبات غير المسندة */
  return DB.orders.filter(o=>o.sellerOrg===org||o.assignedTo===org);
}
/* ═══ إخفاء هوية Blind RFQ قبل الترسية ═══ */
function maskLead(l){
  if(!l) return l;
  if(l.badge!=='blind'||l.id===state.userAwardedLead) return l;
  const sealed={...l};
  sealed.name='🏭 مصنع '+(l.sector||'صناعي')+' — هوية مخفية';
  sealed.co='—'; sealed.contact='—'; sealed.region=(l.region||'').split('—')[0]+'— نطاق صناعي';
  return sealed;
}

/* ───────────── SHEETS ───────────── */
function openSheet(html){
  $('#sheetRoot').innerHTML=`<div class="sheet-bg open" onclick="closeSheet()"></div><div class="sheet open">${html}</div>`;
  document.body.style.overflow='hidden';
  const fcs=document.querySelectorAll('#sheetRoot [data-focus]');
  fcs.forEach(el=>setTimeout(()=>{try{el.scrollIntoView({block:'center',behavior:'smooth'});}catch(e){}},80));
  // bind sheet action buttons (delegated, since render() already ran)
  $('#sheetRoot').querySelectorAll('[data-action]').forEach(el=>{
    el.onclick=(ev)=>{ev.stopPropagation();handleAction(el,ev);};
  });
  $('#sheetRoot').querySelectorAll('[data-urg]').forEach(el=>el.onchange=()=>{
    const k=el.dataset.urg;state.urgentFlow[k]=el.value;
    if(k==='spec'){state.urgentFlow.sub=null;sheetUrgentSpec();}
    else if(k==='sub')sheetUrgentSpec();
    else if(k==='part')sheetUrgentParts();
    else if(k==='ptrack'){state.urgentFlow.pcat='كل القطع';state.urgentFlow.part=null;sheetUrgentParts();}
    else if(k==='pcat'){state.urgentFlow.part=null;sheetUrgentParts();}
  });
  $('#sheetRoot').querySelectorAll('[data-urg-desc]').forEach(el=>el.oninput=()=>{state.urgentFlow.desc=el.value;});
  $('#sheetRoot').querySelectorAll('[data-urg-in]').forEach(el=>el.oninput=()=>{state.urgentFlow[el.dataset.urgIn]=el.value;});
  $('#sheetRoot').querySelectorAll('input[data-urg-photo]').forEach(inp=>inp.onchange=()=>{
    const file=inp.files[0];if(!file)return;
    const r=new FileReader();
    r.onload=e=>{
      state.urgentFlow.photos=state.urgentFlow.photos||[];
      if(state.urgentFlow.photos.length>=2){toast('📷 صورتان كحد أقصى','warn');return;}
      state.urgentFlow.photos.push(e.target.result);
      if(state.urgentFlow.type==='parts')sheetUrgentParts();else sheetUrgentSpec();
      toast('📷 تمت إضافة صورة العطل');
    };
    r.readAsDataURL(file);
  });
  $('#sheetRoot').querySelectorAll('[data-set]').forEach(el=>{
    el.onchange=()=>{
      state.settings[el.dataset.set]=el.checked;
      toast(el.dataset.set==='whatsapp'?'💬 إشعارات واتساب مفعّلة':'📴 وضع بدون إنترنت مفعّل');
    };
  });
}
function closeSheet(){
  $('#sheetRoot').innerHTML='';
  document.body.style.overflow='';
}
window.closeSheet=closeSheet;window.takeDelivery=takeDelivery;
function sheetWrap(title,sub,body,wide){
  return `<div class="sheet-handle"></div><button class="sheet-close" onclick="closeSheet()">✕</button>
    <h3>${title}</h3><div class="sheet-sub">${sub||''}</div>${body}`;
}

/* ───────────── NAV ───────────── */
const NAV_FACTORY=[
  {id:'home',icon:'🏠',label:'الرئيسية'},
  {id:'catalog',icon:'🔍',label:'الكتالوج'},
  {id:'cart',icon:'🛒',label:'السلة'},
  {id:'orders',icon:'📋',label:'طلباتي'},
  {id:'chain',icon:'🔗',label:'التتبع'},
  {id:'more',icon:'⚙️',label:'المزيد'},
];
const NAV_SUPPLIER=[
  {id:'home',icon:'📊',label:'لوحة البيع'},
  {id:'leads',icon:'🎯',label:'رادار الطلب'},
  {id:'store',icon:'🏪',label:'متجري'},
  {id:'quotes',icon:'💬',label:'العروض'},
  {id:'more',icon:'⚙️',label:'المزيد'},
];
const TR={
  home:{ar:'الرئيسية',en:'Home'},catalog:{ar:'الكتالوج',en:'Catalog'},cart:{ar:'السلة',en:'Cart'},orders:{ar:'طلباتي',en:'Orders'},more:{ar:'المزيد',en:'More'},leads:{ar:'رادار الطلب',en:'Lead Radar'},store:{ar:'متجري',en:'My Store'},quotes:{ar:'العروض',en:'Quotes'},profile:{ar:'حسابي',en:'Account'},
  goodMorning:{ar:'صباح الخير',en:'Good morning'},goodEvening:{ar:'مساء الخير',en:'Good evening'},
  urgentBtn:{ar:'🚨 بلاغ طوارئ — قسم الطلبات الفورية',en:'🚨 Emergency report — Instant Orders'},
  needToday:{ar:'⚡ ماذا يحتاج مصنعك اليوم؟',en:'⚡ What does your factory need today?'},
  directEntry:{ar:'اضغط للدخول المباشر',en:'Tap for direct access'},
  tracking:{ar:'📬 متابعتك الحالية',en:'📬 Your follow-ups'},
  purchaseOrders:{ar:'طلبات الشراء والشحنات',en:'Purchase orders & shipments'},
  mixedCart:{ar:'سلة المشتريات المختلطة',en:'Mixed purchase cart'},
  emptyCartHint:{ar:'فارغة — أضف قطع غيار أو خامات أو فني تركيب',en:'Empty — add parts, materials or a technician'},
  techsAvail:{ar:'فنيون تركيب معتمدون',en:'Certified installation technicians'},
  techsAvailSub:{ar:'فنيين متاحين في نطاقك — يتحركون بعد وصول القطعة',en:'technicians available near you — dispatched after parts arrive'},
  offers:{ar:'⚖️ عروض الموردين',en:'⚖️ Supplier offers'},
  offersSub:{ar:'عرضاً موثقاً — رتّب، فلتر، وقارن',en:'verified offers — sort, filter & compare'},
  nOffers:{ar:'عرض',en:'offers'},
  lowest:{ar:'الأدنى',en:'Lowest'},nearest:{ar:'الأقرب',en:'Nearest'},topRated:{ar:'الأعلى',en:'Top rated'},bestMatch:{ar:'الأنسب',en:'Best match'},
  sortLabel:{ar:'⇅ الترتيب',en:'⇅ Sort'},condLabel:{ar:'🆕 الحالة',en:'🆕 Condition'},originLabel:{ar:'🌍 بلد المنشأ',en:'🌍 Origin'},stockLabel:{ar:'📦 المخزون',en:'📦 Stock'},
  allConds:{ar:'🆕 كل الحالات',en:'🆕 All conditions'},condNew:{ar:'🆕 جديد',en:'🆕 New'},condRefurb:{ar:'♻️ مجدد',en:'♻️ Refurbished'},condEquiv:{ar:'≈ مكافئ',en:'≈ Equivalent'},condUsed:{ar:'🟡 مستعمل',en:'🟡 Used'},
  allOrigins:{ar:'🌍 كل بلدان المنشأ',en:'🌍 All origins'},allStocks:{ar:'📦 كل حالات المخزون',en:'📦 All stock states'},
  bestForYou:{ar:'💡 الأنسب لك',en:'💡 Best for you'},
  matchNote:{ar:'«الأنسب لك» = رصيد موزون: السعر 40% + المسافة 20% + الضمان 15% + سرعة التوريد 15% + التقييم 10% — والفلاتر بتأثر عليه',en:'"Best for you" = weighted score: Price 40% + Distance 20% + Warranty 15% + ETA 15% + Rating 10% — filters affect it'},
  showAll:{ar:'عرض كل العروض',en:'Show all offers'},collapse:{ar:'طي القائمة',en:'Collapse'},
  select:{ar:'اختيار',en:'Select'},bestForYouBadge:{ar:'الأنسب لك',en:'Best for you'},
  specs:{ar:'المواصفات الفنية',en:'Technical specs'},alternatives:{ar:'🔄 منتجات بديلة ومكافئة',en:'🔄 Alternative & equivalent products'},
  addToCart:{ar:'أضف للسلة',en:'Add to cart'},inCart:{ar:'✓ في السلة',en:'✓ In cart'},
  price:{ar:'السعر',en:'Price'},distance:{ar:'المسافة',en:'Distance'},etaLabel:{ar:'التوريد',en:'Lead time'},warranty:{ar:'الضمان',en:'Warranty'},rating:{ar:'التقييم',en:'Rating'},condition:{ar:'الحالة',en:'Condition'},stock:{ar:'المخزون',en:'Stock'},
  cartTitle:{ar:'🛒 سلة المشتريات',en:'🛒 Purchase cart'},checkout:{ar:'إتمام الطلب',en:'Checkout'},empty:{ar:'فارغة',en:'Empty'},
  yourAccount:{ar:'حسابي',en:'My account'},prefs:{ar:'🎛️ تفضيلات الحساب',en:'🎛️ Account preferences'},
  language:{ar:'🌐 اللغة',en:'🌐 Language'},appearance:{ar:'🌓 المظهر',en:'🌓 Appearance'},dark:{ar:'🌙 ليلي',en:'🌙 Dark'},light:{ar:'☀️ نهاري',en:'☀️ Light'},
  whatsappNotif:{ar:'🔔 إشعارات واتساب',en:'🔔 WhatsApp notifications'},on:{ar:'مفعّلة ✅',en:'On ✅'},off:{ar:'موقوفة 🔕',en:'Off 🔕'},
  switchPortal:{ar:'تبديل البوابة',en:'Switch portal'},logout:{ar:'تسجيل الخروج',en:'Log out'},settings:{ar:'⚙️ الإعدادات والإدارة',en:'⚙️ Settings & admin'},
  login:{ar:'تسجيل الدخول',en:'Log in'},register:{ar:'+ حساب جديد',en:'+ Sign up'},accountType:{ar:'نوع الحساب',en:'Account type'},
  fullName:{ar:'الاسم الكامل',en:'Full name'},company:{ar:'اسم الشركة / الجهة',en:'Company / Entity'},phone:{ar:'رقم الهاتف',en:'Phone number'},email:{ar:'البريد الإلكتروني',en:'Email'},password:{ar:'كلمة المرور',en:'Password'},
  demoQuick:{ar:'⚡ دخول سريع بحساب جاهز',en:'⚡ Quick access with a ready account'},forgot:{ar:'نسيت كلمة المرور؟',en:'Forgot password?'},
  createAccount:{ar:'إنشاء الحساب',en:'Create account'},demoAccounts:{ar:'👥 حسابات الفريق — اختر للدخول',en:'👥 Demo accounts — pick to autofill'},
  p_parts:{ar:'قطع الغيار',en:'Spare parts'},p_mro:{ar:'مستلزمات MRO',en:'MRO supplies'},p_raw:{ar:'خامات وإضافات',en:'Raw materials'},p_machines:{ar:'ماكينات وخطوط',en:'Machines & lines'},p_companies:{ar:'شركات موثقة',en:'Verified companies'},p_technicians:{ar:'فنيون تركيب',en:'Installers'},p_consultants:{ar:'استشاريون',en:'Consultants'},p_urgent:{ar:'طلب عاجل',en:'Urgent request'},
  todayOffers:{ar:'🏆 عروض اليوم — قطع غيار مطابقة لماكينتك',en:"🏆 Today's offers — parts matching your machines"},
  offlineNote:{ar:'💡 يعمل التطبيق داخل العنبر بدون إنترنت — الكتالوج والسلة محفوظان محلياً ويُزامنان فور الاتصال.',en:'💡 Works offline inside the plant — catalog & cart are saved locally and sync when online.'},
  verifiedSuppliers:{ar:'مورد موثق',en:'Verified supplier'},industrialProducts:{ar:'منتج صناعي',en:'Industrial products'},governorates:{ar:'محافظة تغطية',en:'Governorates covered'},completedOrders:{ar:'طلب مكتمل',en:'Orders completed'},
  etaTerms:{ar:'💳 دفع آجل ETA',en:'💳 ETA credit terms'},warrantyBadge:{ar:'🛡 ضمان معتمد',en:'🛡 Certified warranty'},liveTracking:{ar:'🚚 تتبع لحظي',en:'🚚 Live tracking'},privacy:{ar:'🔒 خصوصية محمية',en:'🔒 Privacy protected'},
  platformTag:{ar:'منصة السوق الصناعي B2B — كل احتياجات مصنعك في مكان واحد',en:'B2B Industrial Marketplace — all your factory needs in one place'},
  sortBest:{ar:'💡 الأنسب لك',en:'💡 Best for you'},sortPrice:{ar:'الأفضل سعراً',en:'Best price'},sortDist:{ar:'الأقرب',en:'Nearest'},sortEta:{ar:'الأسرع توريداً',en:'Fastest delivery'},sortWarranty:{ar:'الأطول ضماناً',en:'Longest warranty'},sortRating:{ar:'الأعلى تقييماً',en:'Top rated'},
  offersCount:{ar:'عرضاً موثقاً — رتّب، فلتر، وقارن',en:'verified offers — sort, filter & compare'},offerWord:{ar:'عرض',en:'offers'},
  perPc:{ar:'ج.م/قطعة',en:'EGP/pc'},selectBtn:{ar:'اختيار',en:'Select'},selectedTag:{ar:'✓ محدد',en:'✓ Selected'},
  compareBar:{ar:'عروض للمقارنة',en:'offers to compare'},clear:{ar:'مسح',en:'Clear'},viewCompare:{ar:'عرض المقارنة',en:'Compare'},
  fromEGP:{ar:'من ج.م',en:'from EGP'},masterTag:{ar:'ماستر:',en:'Master:'},sameCarten:{ar:'✓ في السلة',en:'✓ In cart'},
  etaUnit:{ar:'يوم عمل',en:'workdays'},dayUnit:{ar:'يوم',en:'days'},warrantyUnit:{ar:'يوم',en:'days'},
  showAllOffers:{ar:'عرض كل العروض',en:'Show all offers'},collapseList:{ar:'طي القائمة',en:'Collapse'},
  accountTitle:{ar:'⚙️ الحساب',en:'⚙️ Account'},taxNumber:{ar:'الرقم الضريبي',en:'Tax number'},accountTypeLabel:{ar:'نوع الحساب',en:'Account type'},companyAddress:{ar:'📍 عنوان الشركة',en:'📍 Company address'},
  fromRamadan:{ar:'عن العاشر من رمضان',en:'from 10th of Ramadan'},arriveIn:{ar:'وصول',en:'ETA'},deliveryCost:{ar:'توصيل',en:'delivery'},
  signInTitle:{ar:'تسجيل الدخول',en:'Sign in'},verifyAccount:{ar:'بيانات الدخول غير صحيحة — تحقق من البيانات أو استخدم حساباً من القائمة',en:'Invalid credentials — check your details or use a listed account'},
  enterPhone:{ar:'أدخل رقم الهاتف أو البريد الإلكتروني',en:'Enter phone or email'},enterPass:{ar:'أدخل كلمة المرور',en:'Enter password'},
  nameRequired:{ar:'أدخل الاسم الكامل',en:'Enter full name'},companyRequired:{ar:'أدخل اسم الشركة / الجهة',en:'Enter company name'},phoneRequired:{ar:'أدخل رقم هاتف صحيح (11 رقم)',en:'Enter a valid phone (11 digits)'},emailInvalid:{ar:'البريد الإلكتروني غير صحيح',en:'Invalid email'},passShort:{ar:'كلمة المرور يجب أن تكون 6 أحرف على الأقل',en:'Password must be at least 6 chars'},passMismatch:{ar:'كلمتا المرور غير متطابقتين',en:'Passwords do not match'},
  processing:{ar:'⏳ جاري المعالجة...',en:'⏳ Processing...'},welcomeBackFactory:{ar:'🏭 مرحباً بعودتك — بوابة المصنع',en:'🏭 Welcome back — Factory portal'},welcomeBackSupplier:{ar:'📦 مرحباً بعودتك — بوابة المورد',en:'📦 Welcome back — Supplier portal'},
  accountCreatedFactory:{ar:'✅ تم إنشاء حساب المصنع — مرحباً بك في INDUSTRIX',en:'✅ Factory account created — welcome to INDUSTRIX'},accountCreatedSupplier:{ar:'✅ تم إنشاء حساب المورد — مرحباً بك في INDUSTRIX',en:'✅ Supplier account created — welcome to INDUSTRIX'},
};
const I18N={
  ar:{home:'الرئيسية',catalog:'الكتالوج',cart:'السلة',orders:'طلباتي',more:'المزيد',leads:'رادار الطلب',store:'متجري',quotes:'العروض',profile:'حسابي'},
  en:{home:'Home',catalog:'Catalog',cart:'Cart',orders:'Orders',more:'More',leads:'Lead Radar',store:'My Store',quotes:'Quotes',profile:'Account'},
};
function tr(k){const row=TR[k];if(!row)return k;return row[state.lang==='en'?'en':'ar'];}
function setLang(l){
  state.lang=l;
  try{localStorage.setItem('ix_lang',l);}catch(e){}
  const ar=l==='ar';
  document.documentElement.lang=ar?'ar':'en';
  document.documentElement.dir=ar?'rtl':'ltr';
renderNav();render();
  toast(ar?'🌐 اللغة: العربية':'🌐 Language: English');
}
function navItems(){
  if(state.role!=='supplier')return NAV_FACTORY;
  const env=supplierEnv();
  if(Array.isArray(env.nav))return env.nav;
  if(env.key==='install')return [{id:'home',icon:'📊',label:'لوحة العمليات'},{id:'leads',icon:'🎯',label:'الفرص'},{id:'tech',icon:'🔧',label:'أوامر العمل'},{id:'tracking',icon:'📡',label:'التتبع'},{id:'cycles',icon:'🔄',label:'الدورات'},{id:'quotes',icon:'💬',label:'العروض'},{id:'more',icon:'⚙️',label:'المزيد'}];
  const base=NAV_SUPPLIER.map(n=>({...n,label:env.nav[n.id]||n.label}));
  /* التتبع جزء من كل بيئة مورد: أمر البيع ← الشحنة */
  const at=Math.max(base.findIndex(n=>n.id==='leads'),0);
  base.splice(at+1,0,{id:'tracking',icon:'📡',label:env.nav.tracking||'التتبع'});
  base.splice(at+2,0,{id:'cycles',icon:'🔄',label:env.nav.cycles||'الدورات'});
  return base;
}
function renderNav(){
  const t=(I18N[state.lang]||I18N.ar);
  $('#bottomNav').innerHTML=navItems().map(n=>{
    const lbl=state.role==='supplier'?(n.label||t[n.id]||n.label):(t[n.id]||n.label);
    return `<button class="nav-item ${state.view===n.id?'active':''}" data-nav="${n.id}">
      <span class="ni">${n.icon}</span>${lbl}${n.id==='cart'&&state.cart.length?'<span class="ndot"></span>':''}
    </button>`;
  }).join('');
  document.querySelectorAll('.nav-item').forEach(b=>b.onclick=()=>go(b.dataset.nav));
}
function go(v){state.view=v;render();window.scrollTo(0,0);}
function render(){
  renderNav();updateCartFab();
  const v=$('#view');
  $('#topSearch').classList.toggle('hidden',!(state.role==='factory'&&['home','catalog'].includes(state.view)));
  const tg=$('#topGreeting');
  if(state.role){
    const hr=new Date().getHours(),greet=hr<12?tr('goodMorning'):tr('goodEvening');
    const defWho=state.role==='factory'?'م. أحمد 👋 — مصنع الدلتا للصناعات الغذائية • العاشر من رمضان':'م. كريم 👋 — الشركة الهندسية للأتمتة';
    const who=state.user?`${state.user.name} 👋 — ${state.user.co}`:defWho;
    tg.textContent=(state.role==='factory'?'🏭 ':'📦 ')+greet+', '+who;
    tg.classList.remove('hidden');
  }else tg.classList.add('hidden');
  const av=$('#avatarBtn');if(av)av.textContent=state.user?state.user.name.split(/\s+/).filter(Boolean).slice(0,2).map(w=>w[0]).join(''):'م.أ';
  if(state.role==='factory'){
    if(state.view==='home')v.innerHTML=vFactoryHome();
    else if(state.view==='catalog')v.innerHTML=state.browseType==='product'?vProductDetail():vCatalog();
    else if(state.view==='cart')v.innerHTML=vCart();
    else if(state.view==='orders')v.innerHTML=vOrders();
    else if(state.view==='chain')v.innerHTML=vFactoryChain();
    else if(state.view==='lifecycle')v.innerHTML=vLifecycle();
    else if(state.view==='browse')v.innerHTML=vBrowse();
    else if(state.view==='axes')v.innerHTML=vAxes();
    else if(state.view==='profile')v.innerHTML=vProfile();
    else v.innerHTML=vFactoryMore();
  }else{
    if(state.view==='home')v.innerHTML=vSupplierHome();
    else if(state.view==='leads')v.innerHTML=vLeads();
    else if(state.view==='store')v.innerHTML=vStore();
    else if(state.view==='quotes')v.innerHTML=vQuotes();
    else if(state.view==='trips')v.innerHTML=vTrips();
    else if(state.view==='tracking')v.innerHTML=vTracking();
    else if(state.view==='cycles')v.innerHTML=vPartyLifecycle();
    else if(state.view==='tech')v.innerHTML=vTechTrips();
    else if(state.view==='profile')v.innerHTML=vProfile();
    else v.innerHTML=vSupplierMore();
  }
  bindView();
}

/* ═══════════ FACTORY VIEWS ═══════════ */
function vFactoryHome(){
  return `
  <div class="card pad" style="background:linear-gradient(135deg,#0A2A5E,#124A8C 60%,#0066BB);color:#fff;border:none;margin-bottom:14px;position:relative;overflow:hidden">
    <div style="position:absolute;top:-30px;left:-30px;width:110px;height:110px;border-radius:50%;background:rgba(34,187,255,.12)"></div>
    <div style="position:absolute;bottom:-40px;right:-20px;width:130px;height:130px;border-radius:50%;background:rgba(34,187,255,.08)"></div>
    <div style="display:flex;align-items:center;gap:12px;position:relative">
      <div style="width:52px;height:52px;border-radius:14px;background:#fff;display:grid;place-items:center;flex-shrink:0;padding:4px">
        <img src="industrx-professional-logo.png" alt="INDUSTRIX" style="width:100%;height:100%;object-fit:contain">
      </div>
      <div>
        <div style="font-weight:900;font-size:17px;letter-spacing:.5px">INDUSTRIX</div>
        <div style="font-size:10.5px;opacity:.8;font-weight:600">${tr('platformTag')}</div>
      </div>
    </div>
    <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:14px;position:relative">
      ${[
        [String(PRODUCTS.length),'أصناف معتمدة'],
        [String(new Set(PRODUCTS.flatMap(p=>p.suppliers.map(x=>x.name))).size),'موردون معتمدون'],
        [String(myOrders().filter(o=>o.step<o.steps.length-1).length),'طلبات نشطة'],
        [String(DB.quotes.filter(q=>q.status==='new').length),'عروض واردة']
      ].map(s=>`
        <div style="text-align:center;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.12);border-radius:12px;padding:9px 4px">
          <div style="font-size:15px;font-weight:900">${s[0]}</div>
          <div style="font-size:8.5px;opacity:.75;font-weight:700;margin-top:2px">${s[1]}</div>
        </div>`).join('')}
    </div>
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:12px;position:relative">
      ${[tr('etaTerms'),tr('warrantyBadge'),tr('liveTracking'),tr('privacy')].map(t=>`<span style="font-size:9.5px;font-weight:700;background:rgba(34,187,255,.15);border:1px solid rgba(34,187,255,.25);padding:3px 9px;border-radius:99px">${t}</span>`).join('')}
    </div>
  </div>

  <button class="btn btn-danger mt14" data-action="urgent-sheet" style="font-size:15px;padding:15px">
    ${tr('urgentBtn')}
  </button>

  ${(()=>{const o=myOrders().find(x=>x.shipping);if(!o)return '';const otr=orderShipTrips(o)[0];return `
  <div class="section-title">👤 مندوب التوصيل الحالي</div>
  ${o.shipping.courier?courierBlock(o.shipping.courier,{order:o.id}):`<div class="card pad" style="margin-bottom:10px;background:#FFFBEB;border-color:#FDE68A">
    <b style="font-size:12px;color:#92400E">⏳ الناقل مُرسّى — المندوب يُعيَّن قبل التحميل</b>
    <div style="font-size:11px;color:#78350F;margin-top:4px">الناقل: ${esc(o.shipping.supplier)} • سيظهر اسم المندوب ورقم التشغيل فور التعيين.</div>
  </div>`}
  ${otr?`<div class="card pad" style="margin-bottom:10px;background:#F8FBFF;border-color:#BFDBFE">
    <div style="display:flex;justify-content:space-between;align-items:center">
      <b style="font-size:12px">📡 تتبع الشحنة ${esc(otr.id)}</b>
      <span class="badge ${otr.stage>=4?'b-green':otr.stage>=2?'b-blue':'b-amber'}">${TRIP_STAGES[otr.stage]}</span>
    </div>
    <div style="height:7px;border-radius:99px;background:#E2E8F0;margin:10px 0 6px;overflow:hidden"><div style="height:100%;width:${Math.round((otr.stage+(otr.stage>=4?1:0))/TRIP_STAGES.length*100)}%;background:linear-gradient(90deg,#0066BB,#22BBFF);border-radius:99px"></div></div>
    <div style="font-size:11px;color:#1E40AF;font-weight:700">➡️ ${otr.stage>=4?'مكتملة ومُثبت استلامها':(tripStageOf(otr).ok?tripStageOf(otr).label:'بانتظار تحديث الناقل')}</div>
    <button class="btn btn-primary btn-sm mt8" data-action="open-track" data-order="${o.id}" style="width:100%">📡 عرض التتبع الكامل والتايم لاين</button>
  </div>`:''}`;})()}

  <div class="section-title">🔐 مركز المشتريات والاعتماد</div>
  <div class="card pad" style="margin-bottom:14px">
    <div class="kv"><span class="muted">حد الاعتماد الحالي</span><b style="font-size:11.5px;color:var(--green)">حتى 50,000 ج.م دون اعتماد إضافي</b></div>
    <div class="kv"><span class="muted">فوق الحد</span><b style="font-size:11.5px">اعتماد مدير الميزانية قبل الإصدار</b></div>
    <div class="kv"><span class="muted">فصل المهام</span><b style="font-size:11.5px">من يطلب ≠ من يعتمد ≠ من يستلم</b></div>
    <div class="kv"><span class="muted">هوية الطلبات المجهولة</span><b style="font-size:11.5px">محفوظة حتى الترسية</b></div>
    <div class="kv"><span class="muted">إثبات الاستلام</span><b style="font-size:11.5px">كود أحادي لكل شحنة من بوابة المصنع</b></div>
    ${(()=>{
      const pend=DB.orders.filter(o=>o.buyerOrg===myOrg()&&o.pendingApproval);
      return pend.length?`<div class="divider"></div><b style="font-size:11.5px;color:var(--amber)">⏳ ${pend.length} أمر شراء بانتظار اعتماد الميزانية</b>
        ${pend.slice(0,2).map(o=>`<div class="kv" style="font-size:11px"><span>${esc(o.id)}</span><b style="font-size:11px">${fmt(o.total)}</b>
          <button class="chip" style="padding:3px 9px;font-size:10px" data-action="approve-po" data-id="${o.id}">اعتماد</button></div>`).join('')}`:'';
    })()}
    <div style="display:flex;gap:6px;margin-top:10px">
      <button class="btn btn-primary btn-sm" data-action="gov-open" style="flex:1">النشاط والصلاحيات</button>
      <button class="btn btn-ghost btn-sm" data-action="invite-member" style="flex:1">إدارة الفريق</button>
    </div>
  </div>

  <div class="section-title">${tr('needToday')} <small>${tr('directEntry')}</small></div>
  <div class="portal-grid">
    ${PORTALS.map(p=>`
      <button class="portal" data-portal="${p.key}" ${p.urgent?'style="background:#FEF2F2"':''}>
        ${p.urgent?'<span class="pcount">!</span>':''}
        <span class="pi" style="background:${p.bg}">${p.icon}</span>
        <b>${tr('p_'+p.key)||p.label}</b>
      </button>`).join('')}
  </div>

  <div class="section-title">${tr('tracking')}</div>
  <button class="queue-row" data-action="goto-orders">
    <span class="q-ico" style="background:#FEF3C7">📋</span>
    <span class="q-txt"><b>${tr('purchaseOrders')}</b><small>3 طلبات نشطة — أحدثها PO-2481 قيد التجهيز</small></span>
    <span class="q-count">3</span>
  </button>
  <button class="queue-row" data-action="goto-cart">
    <span class="q-ico" style="background:#DBEAFE">🛒</span>
    <span class="q-txt"><b>${tr('mixedCart')}</b><small>${state.cart.length? state.cart.length+' أصناف من '+uniqueSupplierCount()+' موردين — جاهزة للتسعير':tr('emptyCartHint')}</small></span>
    <span class="q-count">${state.cart.length||'0'}</span>
  </button>
  <button class="queue-row" data-action="goto-techs">
    <span class="q-ico" style="background:#FEE2E2">🔧</span>
    <span class="q-txt"><b>${tr('techsAvail')}</b><small>${TECHNICIANS.length} ${tr('techsAvailSub')}</small></span>
    <span class="q-count" style="background:var(--red)">!</span>
  </button>

  <div class="section-title">💰 عروض أسعار واردة <small>${DB.quotes.length} جديدة</small></div>
  <div class="card pad">
    ${(()=>{const groups={};DB.quotes.forEach(q=>{(groups[q.rfqId]=groups[q.rfqId]||[]).push(q)});const g=Object.entries(groups).slice(0,3);return g.map(([rid,qs])=>{const lead=DB.leads.find(l=>l.id===rid);return `<div class="kv"><span><b style="font-size:11.5px">${qs[0].title}</b><br><small class="muted">${lead?lead.name:qs[0].from} • ${qs.length} عروض${qs.some(x=>x.status==='won')?' • 🏆 مُرسّى':''}</small></span><button class="chip" style="padding:4px 10px;font-size:10.5px;flex-shrink:0" data-action="compare-quotes" data-id="${rid}">⚖️ قارن</button></div>`}).join('')||'<div class="empty">لا عروض جديدة بعد — ستصلك هنا فور إرسال الموردين</div>'})()}
  </div>

  <div class="section-title">${tr('todayOffers')}</div>
  ${PRODUCTS.filter(p=>p.track==='parts').slice(0,2).map(p=>prodCard(p)).join('')}
  <div class="step-note">${tr('offlineNote')}</div>`;
}

function prodCard(p){
  ensureMarketOffers(p);
  const prices=p.suppliers.map(s=>s.price);
  const minP=Math.min(...prices),maxP=Math.max(...prices);
  const range=minP===maxP?egp(minP):egp(minP)+' – '+egp(maxP);
  return `
  <div class="prod-card" data-action="product" data-id="${p.id}">
    <div class="prod-img">${p.emoji}</div>
    <div class="prod-body">
      <div class="prod-name">${p.name}</div>
      <div class="prod-meta">
        <span class="badge b-blue">${p.cat}</span>
        <span class="badge b-green">${p.suppliers[0].stock}</span>
        <span class="badge b-navy">${p.suppliers.length} عروض</span>
        ${p.cas!=='—'?`<span class="badge b-eta">CAS ${p.cas}</span>`:''}
        ${state.searchAll?`<span class="badge b-amber">${TRACK_LABEL[p.track]||p.track}</span>`:''}
      </div>
      <div class="prod-price"><b>${range}</b> <small>ج.م / ${p.unit} ${minP!==maxP?'— نطاق العروض':''}</small></div>
      <div class="prod-sup">🏷️ ${p.suppliers.length} موردين موثقين • ⚡ أقربهم على بعد ${Math.min(...p.suppliers.map(s=>s.dist))} كم</div>
    </div>
    <div class="prod-cta"><button class="btn btn-primary btn-sm" data-action="quick-add" data-id="${p.id}">+ سلة</button></div>
  </div>`;
}

/* ═══ تصفح متعدد المحاور — نفس بطاقة المنتج من 4 مداخل ═══ */
function axisFiltered(){
  const ax=state.browseAxis,val=state.axisVal;
  if(ax==='partno')return PRODUCTS.filter(p=>{const c=PRODUCT_CODES[p.id]||{};return (p.name+p.nameEn+p.part+p.master+p.cas+(c.gtin||'')+(c.egs||'')).includes(state.query.trim());});
  return PRODUCTS.filter(p=>{const a=AXIS_OF[p.id]||{};return a[ax]===val;});
}
function vAxes(){
  const ax=state.browseAxis;
  if(!ax){
    return `
    <div class="section-title">🧭 تصفح متعدد المحاور <small>نفس الكتالوج — 4 طرق للفرز</small></div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
      ${Object.entries(AXES).map(([k,a])=>`
      <button class="card pad" data-action="axis-open" data-axis="${k}" style="text-align:right;cursor:pointer">
        <div style="font-size:22px">${a.label.split(' ')[0]}</div>
        <div style="font-size:13px;font-weight:800;margin-top:6px">${a.label.slice(2)}</div>
        <div style="font-size:10.5px;color:var(--mut);margin-top:4px">${a.sub}</div>
      </button>`).join('')}
    </div>
    <div class="step-note">🧠 كل المدخلات تعيد نفس بطاقة المنتج — بلا تكرار بيانات أو مسارات منفصلة.</div>`;
  }
  // داخل محور — قيم الفرز
  let vals=[];
  if(ax==='eng')vals=[...new Set(PRODUCTS.map(p=>AXIS_OF[p.id]?.eng).filter(Boolean))];
  else if(ax==='machine')vals=Object.keys(MACHINE_TREE);
  else if(ax==='sector')vals=SECTOR_LIST;
  const list=ax==='partno'?[]:axisFiltered();
  return `
  <button class="btn btn-ghost btn-sm" data-action="axis-back" style="margin-bottom:10px">→ كل المحاور</button>
  <div class="section-title">${AXES[ax].label} <small>${AXES[ax].sub}</small></div>
  ${ax==='partno'?`
    <div class="card pad">
      <input id="axisSearch" placeholder="رقم القطعة / الباركود / الماركة / CAS…" value="${esc(state.query)}" style="width:100%;padding:12px;border:1.5px solid var(--line);border-radius:12px;font-family:inherit">
      <div style="font-size:11px;color:var(--mut);margin-top:6px">يبحث في كل المسارات: قطع غيار + MRO + خامات + ماكينات</div>
    </div>
    <div style="margin-top:10px">${axisFiltered().map(p=>prodCard(p)).join('')||'<div class="empty">لا نتائج — جرّب رقم جزء آخر</div>'}</div>`
  :`
    ${ax==='machine'?`<div class="card pad" style="margin-bottom:10px"><b style="font-size:11.5px">🌳 شجرة نوع الماكينة</b>${Object.entries(MACHINE_TREE).map(([m,subs])=>`<div class="kv"><span class="muted">${m}</span><b style="font-size:10.5px">${subs.join(' • ')}</b></div>`).join('')}</div>`:''}
    <div class="chip-row">${vals.map(v=>`<button class="fchip ${state.axisVal===v?'active':''}" data-action="axis-val" data-val="${v}">${v}</button>`).join('')}</div>
    <div style="margin-top:10px">${state.axisVal?list.map(p=>prodCard(p)).join('')||'<div class="empty">لا منتجات في هذا الفرع</div>':'<div class="empty">اختر قيمة من الأعلى لعرض المنتجات</div>'}</div>`}`;
}
function vCatalog(){
  const tracks=[
    {id:'parts',label:'⚙️ قطع غيار'},{id:'mro',label:'🧰 MRO'},
    {id:'raw',label:'🧪 خامات'},{id:'machines',label:'🏭 ماكينات'},
  ];
  const q=state.query.trim();
  const searching=state.searchAll&&q.length>0;
  const list=PRODUCTS.filter(p=>
    (searching||p.track===state.track) &&
    (searching||state.cat==='كل القطع'||p.cat===state.cat) &&
    (!q||(p.name+p.nameEn+p.part+p.cat+p.cas+p.master).includes(q))
  );
  return `
  <button class="btn btn-ghost btn-sm" data-action="goto-axes" style="margin-bottom:10px;width:100%">🧭 تصفح متعدد المحاور — نفس الكتالوج، 4 مداخل</button>
  <div class="chip-row">${tracks.map(t=>`<button class="fchip ${state.track===t.id?'active':''}" data-track="${t.id}">${t.label}</button>`).join('')}</div>
  <div class="cat-layout">
    <div class="cat-side">
      ${CATEGORIES[state.track].map(c=>`<button class="cat-chip ${state.cat===c?'active':''}" data-cat="${c}">${c}</button>`).join('')}
    </div>
    <div class="cat-main">
      ${q?`<div class="step-note" style="margin-top:0">🔎 نتائج البحث عن «${esc(q)}» — ${list.length} صنف ${searching?'(كل المسارات)':''}</div>`:''}
      ${list.length?list.map(p=>prodCard(p)).join(''):`<div class="empty"><span class="e-ico">🔍</span>لا توجد نتائج — جرّب مسح باركود القطعة أو توسيع الفلتر</div>`}
      <div class="step-note">🧠 <span>نفس القطعة تظهر من 4 مداخل: نوع الماكينة، التخصص الهندسي، الماركة/رقم القطعة، وCAS/E-Number.</span></div>
    </div>
  </div>`;
}

function vProductDetail(){
  const p=state.selectedProduct;
  if(!p){state.browseType=null;return vCatalog();}
  ensureMarketOffers(p);
  const st=state.cmp;
  const specs=SPECS[p.id]||[];
  const prices=p.suppliers.map(s=>s.price);
  const minP=Math.min(...prices),maxP=Math.max(...prices);
  return `
  <button class="btn btn-ghost btn-sm" data-action="back-catalog" style="margin-bottom:10px">→ رجوع للكتالوج</button>
  <div class="card pad">
    <div style="display:flex;gap:14px;align-items:flex-start">
      <div class="prod-img" style="width:64px;height:64px;font-size:30px">${p.emoji}</div>
      <div style="flex:1">
        <div style="font-size:15px;font-weight:900;line-height:1.5">${p.name}</div>
        <div style="font-size:11px;color:var(--mut);margin-top:4px">رقم القطعة: <b style="color:var(--navy)">${p.part}</b>${p.cas!=='—'?' • CAS: '+p.cas:''}</div>
        <div class="prod-meta" style="margin-top:7px"><span class="badge b-blue">${p.cat}</span>${p.master?`<span class="badge b-navy">🏷️ ماستر: ${p.master}</span>`:''}<span class="badge b-green">متوفر للتركيب</span></div>
      </div>
    </div>
    ${p.dataState?`<div class="card pad" style="margin-top:10px;background:${p.dataState==='fixed'?'#ECFDF5':'#FFFBEB'};border-color:${p.dataState==='fixed'?'#A7F3D0':'#FDE68A'}">
      <b style="font-size:11.5px;color:${p.dataState==='fixed'?'#047857':'#92400E'}">${p.dataState==='fixed'?'✅ بطاقة مطابقة لمرجع المصنع':'⚠️ مواصفات قيد التثبيت الهندسي'}</b>
      <div style="font-size:11px;line-height:1.8;color:${p.dataState==='fixed'?'#065F46':'#78350F'};margin-top:5px">${esc(p.dataNote||'')}</div>
    </div>`:''}
    <p style="font-size:12px;color:var(--mut);line-height:1.8;margin-top:12px">${p.desc}</p>
    ${p.moq?`<div class="badge b-amber" style="margin-top:8px">📦 حد أدنى ${p.moq} ${p.unit} — مضاعفات ${p.packStep||p.moq}</div>`:''}
    ${p.project?`<div class="badge b-navy" style="margin-top:8px">🏗️ يُدار كمشروع: URS ← عرض فني ← FAT/SAT</div>`:''}
    <div style="font-size:12.5px;margin-top:10px"><span class="muted">نطاق عروض الموردين: </span><b style="color:var(--blue);font-size:15px">${minP===maxP?egp(minP):egp(minP)+' – '+egp(maxP)} ج.م</b> <span class="muted">/ ${p.unit}</span></div>
    <button class="btn btn-ghost btn-sm mt8" data-action="compatible">🧩 هل هذه القطعة متوافقة مع ماكينات مصنعي؟</button>
  </div>

  ${specs.length?`
  <div class="section-title">📋 المواصفات الفنية <small>بطاقة المنتج الموحدة</small></div>
  <div class="card pad">
    ${PRODUCT_CODES[p.id]?`<div style="display:flex;gap:10px;margin-bottom:8px;font-size:11px;color:var(--mut);font-weight:700"><span>🏷️ GTIN: <b style="color:var(--txt)">${PRODUCT_CODES[p.id].gtin}</b></span><span>🇪🇬 EGS: <b style="color:var(--txt)">${PRODUCT_CODES[p.id].egs}</b></span></div>`:''}
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:0">
      ${specs.map((s,i)=>`
        <div style="padding:9px 0;border-top:${i>=2?'1px solid #F1F5F9':'none'};${i%2===0?'border-left:1px solid #F1F5F9;padding-left:12px':''}">
          <div style="font-size:10px;color:var(--mut);font-weight:700">${s[0]}</div>
          <div style="font-size:12px;font-weight:800;color:var(--navy)">${s[1]}</div>
        </div>`).join('')}
    </div>
  </div>`:''}

  ${(()=>{
    const alts=(p.alts||[]).map(a=>({a,ap:productById(a.id)})).filter(x=>x.ap);
    if(!alts.length)return '';
    return `
  <div class="section-title">🔄 بدائل ونسخ بديلة <small>التصنيف يوضح: مطابق / بديل وظيفي / غير متحقق</small></div>
  ${alts.map(({a,ap})=>{
    ensureMarketOffers(ap);
    const ps=ap.suppliers.map(s=>s.price);
    const inCart=state.cart.find(c=>c.productId===ap.id);
    return `
    <div class="offer-row" data-action="product" data-id="${ap.id}">
      <div class="prod-img" style="width:42px;height:42px;font-size:20px">${ap.emoji}</div>
      <div class="offer-main">
        <div class="offer-name">${ap.name}
          <span class="badge ${a.rel==='exact'?'b-green':a.rel==='functional'?'b-amber':'b-gray'}">${a.rel==='exact'?'مطابق تماماً':a.rel==='functional'?'بديل وظيفي يحتاج تعديلاً':'غير متحقق'}</span>
        </div>
        <div class="offer-mini">🏷️ ماستر: ${ap.master||'—'} • ${a.note}${inCart?' • ✓ في السلة':''}</div>
      </div>
      <div class="offer-side"><div class="offer-price">${egp(Math.min(...ps))}<small> من ج.م</small></div></div>
    </div>`;
  }).join('')}`;
  })()}

  ${(()=>{
    const offers=[...p.suppliers];
    const SORTS={best:tr('sortBest'),price:tr('sortPrice'),dist:tr('sortDist'),eta:tr('sortEta'),warranty:tr('sortWarranty'),rating:tr('sortRating')};
    // weighted match score: price 40% + distance 20% + warranty 15% + eta 15% + rating 10%
    const ps=offers.map(s=>priceFor(p,s.id,1)), minP=Math.min(...ps), maxP=Math.max(...ps), maxD=Math.max(...offers.map(s=>s.dist)), maxW=Math.max(...offers.map(s=>s.warranty||0),1);
    const scoreOf=s=>{
      const pr=priceFor(p,s.id,1);
      return 0.40*((maxP-pr)/(maxP-minP||1)) + 0.20*((maxD-s.dist)/(maxD||1)) + 0.15*((s.warranty||0)/maxW) + 0.15*((12-(s.eta||12))/12) + 0.10*((s.rating-4)/1);
    };
    const sorters={
      best:(a,b)=>scoreOf(b)-scoreOf(a),
      price:(a,b)=>priceFor(p,a.id,1)-priceFor(p,b.id,1),
      dist:(a,b)=>a.dist-b.dist,
      eta:(a,b)=>(a.eta||0)-(b.eta||0),
      warranty:(a,b)=>(b.warranty||0)-(a.warranty||0),
      rating:(a,b)=>b.rating-a.rating,
    };
    const origins=[...new Set(offers.map(s=>s.origin).filter(Boolean))];
    const stocks=[...new Set(offers.map(s=>s.stock))];
    const COND_OPTS=[['all',tr('allConds')],['new',tr('condNew')],['refurb',tr('condRefurb')],['equiv',tr('condEquiv')],['used',tr('condUsed')]];
    const list=offers.filter(s=>
      (st.cond==='all'||condTypeOf(s)===st.cond)&&
      (st.origin==='all'||s.origin===st.origin)&&
      (st.stock==='all'||s.stock===st.stock)
    ).sort(sorters[st.sort]||sorters.best);
    const bestMatchId=list.length?list.reduce((a,s)=>scoreOf(s)>scoreOf(a)?s:a).id:null;
    const bestPriceId=offers.reduce((a,s)=>priceFor(p,s.id,1)<priceFor(p,a.id,1)?s:a).id;
    const nearest=Math.min(...offers.map(s=>s.dist));
    const topRated=Math.max(...offers.map(s=>s.rating));
    const visible=st.expanded?list:list.slice(0,6);
    return `
  <div class="section-title">${tr('offers')} <small>${offers.length} ${tr('offersSub')}</small></div>
  <div class="card pad" style="margin-bottom:10px">
    <div style="display:flex;gap:12px;font-size:10.5px;color:var(--mut);font-weight:700;margin-bottom:10px;flex-wrap:wrap">
      <span>📊 <b style="color:var(--navy)">${offers.length}</b> ${tr('offerWord')}</span>
      <span>💰 ${tr('lowest')} <b style="color:var(--blue)">${egp(priceFor(p,bestPriceId,1))}</b></span>
      <span>📍 ${tr('nearest')} <b style="color:var(--navy)">${nearest} كم</b></span>
      <span>⭐ ${tr('topRated')} <b style="color:var(--navy)">${topRated}</b></span>
      <span>💡 ${tr('bestMatch')} <b style="color:#059669">${egp(priceFor(p,bestMatchId||bestPriceId,1))}</b></span>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
      <select class="cmp-select" data-cmp-sort style="grid-column:1/-1">
        ${Object.entries(SORTS).map(([k,l])=>`<option value="${k}" ${st.sort===k?'selected':''}>⇅ ${l}</option>`).join('')}
      </select>
      <select class="cmp-select" data-cmp-cond>
        ${COND_OPTS.map(([k,l])=>`<option value="${k}" ${st.cond===k?'selected':''}>${l}</option>`).join('')}
      </select>
      <select class="cmp-select" data-cmp-origin>
        <option value="all" ${st.origin==='all'?'selected':''}>🌍 ${tr('allOrigins')}</option>
        ${origins.map(o=>`<option value="${o}" ${st.origin===o?'selected':''}>🌍 ${o}</option>`).join('')}
      </select>
      <select class="cmp-select" data-cmp-stock style="grid-column:1/-1">
        <option value="all" ${st.stock==='all'?'selected':''}>📦 ${tr('allStocks')}</option>
        ${stocks.map(o=>`<option value="${o}" ${st.stock===o?'selected':''}>📦 ${o}</option>`).join('')}
      </select>
    </div>
    <div style="font-size:9.5px;color:var(--mut);margin-top:8px;padding-top:8px;border-top:1px dashed var(--line)">
      💡 ${tr('matchNote')}
    </div>
  </div>
  ${visible.map((s,i)=>{
    const inCart=state.cart.find(c=>c.productId===p.id&&c.supplierId===s.id);
    const meta=SUPPLIER_META[s.id]||{cond:'أصلي',condColor:'b-gray',resp:'—',jobs:0};
    const tp=priceFor(p,s.id,1);
    const sel=st.selected.includes(s.id);
    return `
    <div class="offer-row ${s.id===bestPriceId?'best':''} ${inCart?'in-cart':''}" data-action="supplier-profile" data-pid="${p.id}" data-sid="${s.id}">
      <div class="offer-rank">${s.id===bestPriceId?'🏆':'#'+(i+1)}</div>
      <div class="offer-main">
        <div class="offer-name">${s.id===bestMatchId?'<span style="color:#059669">💡</span> ':''}${s.name}
          <span class="badge b-verified">${s.badge}</span>
          <span class="badge ${meta.condColor}">${meta.cond}</span>
          ${s.id===bestMatchId?`<span class="badge" style="background:#DCFCE7;color:#059669">${tr('bestForYouBadge')}</span>`:''}
        </div>
        <div class="offer-mini">📍 ${s.dist} ${state.lang==='en'?'km':''} • ⏱ ${s.eta?s.eta+' '+(state.lang==='en'?'wd':'يوم عمل'):'فوري'} • 🛡 ${s.warranty?s.warranty+' '+(state.lang==='en'?'d':'يوم'):'بدون ضمان'} • ⭐ ${s.rating} • 🌍 ${s.origin||'—'} • ${condOf(s).join(' ')}</div>
      </div>
      <div class="offer-side">
        <div class="offer-price">${egp(tp)}<small> ج.م/${p.unit}</small></div>
        <button class="btn btn-primary btn-xs" data-action="select-supplier" data-pid="${p.id}" data-sid="${s.id}">${inCart?tr('selectedTag'):tr('select')}</button>
      </div>
      <label class="cmp-check" title="إضافة للمقارنة"><input type="checkbox" data-action="cmp-toggle" data-pid="${p.id}" data-sid="${s.id}" ${sel?'checked':''}></label>
    </div>`;
  }).join('')}
  ${!st.expanded&&list.length>6?`<button class="btn btn-ghost btn-sm mt8" data-action="cmp-expand" style="width:100%">${tr('showAllOffers')} (${list.length}) ⬇</button>`
   :st.expanded&&list.length>6?`<button class="btn btn-ghost btn-sm mt8" data-action="cmp-expand" style="width:100%">${tr('collapseList')} ⬆</button>`:''}
  ${st.selected.length?`<div class="cmp-bar">
     <span class="cb-txt">⚖️ ${st.selected.length} / 3 ${tr('compareBar')}</span>
     <button class="btn btn-ghost btn-sm" data-action="cmp-clear" style="color:#fff;border-color:rgba(255,255,255,.3)">${tr('clear')}</button>
     <button class="btn btn-primary btn-sm" data-action="cmp-open">${tr('viewCompare')}</button>
   </div>`:''}`;
  })()}

  <div class="section-title">🧩 خدمات متزامنة مع الطلب</div>
  <label class="add-on-row" style="cursor:pointer">
    <input type="checkbox" data-attach="tech" ${state.attachments.tech?'checked':''} style="width:18px;height:18px">
    <span>🔧 <b>فني تركيب متزامن</b> — محجوز الآن، يتحرك أخضر فقط بعد وصول القطعة ( +${fmt(SERVICE_FEE.tech)} )</span>
  </label>
  <label class="add-on-row" style="background:#EFF6FF;border-color:#BFDBFE;color:#1E40AF;cursor:pointer">
    <input type="checkbox" data-attach="consult" ${state.attachments.consult?'checked':''} style="width:18px;height:18px">
    <span>👨‍🔬 <b>استشاري تغذية/جودة</b> — جلسة مراجعة عن بُعد بعد الاستلام ( +${fmt(SERVICE_FEE.consult)} )</span>
  </label>`;
}

function sheetSupplierProfile(pid,sid){
  const p=productById(pid), s=supplierOf(p,sid), meta=SUPPLIER_META[sid]||{cond:'أصلي',condColor:'b-gray',resp:'—',jobs:0};
  const inCart=state.cart.find(c=>c.productId===pid&&c.supplierId===sid);
  const tp=priceFor(p,sid,inCart?inCart.qty:1);
  const pspecs=(SPECS[pid]||[]).slice(0,4);
  openSheet(sheetWrap('🏪 ملف المورد المختصر',s.name,
    `<div class="card pad" style="margin-bottom:12px;background:linear-gradient(135deg,#F8FBFF,#EFF6FF);border-color:#BFDBFE">
      <div style="display:flex;gap:12px;align-items:center">
        <div class="prod-img" style="width:56px;height:56px;font-size:26px">${p.emoji}</div>
        <div style="flex:1;min-width:0">
          <div style="font-size:13.5px;font-weight:900;line-height:1.5">${p.name}</div>
          <div style="font-size:10.5px;color:var(--mut);margin-top:3px">رقم الموديل: <b style="color:var(--navy)">${p.part}</b>${p.cas!=='—'?' • CAS: '+p.cas:''}</div>
          <div class="prod-meta" style="margin-top:5px"><span class="badge b-blue">${p.cat}</span>${p.master?`<span class="badge b-navy">🏷️ ${p.master}</span>`:''}</div>
        </div>
      </div>
      ${pspecs.length?`<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px 12px;margin-top:10px;padding-top:10px;border-top:1px dashed #BFDBFE">
        ${pspecs.map(sp=>`<div><span style="font-size:9.5px;color:var(--mut);font-weight:700">${sp[0]}</span><br><b style="font-size:11.5px;color:var(--navy)">${sp[1]}</b></div>`).join('')}
      </div>`:''}
    </div>
    <div style="display:flex;gap:12px;align-items:center;margin-bottom:12px">
      <div style="width:52px;height:52px;border-radius:14px;background:linear-gradient(135deg,#DBEAFE,#BFDBFE);display:grid;place-items:center;font-size:24px">🏭</div>
      <div style="flex:1">
        <b style="font-size:14px">${s.name}</b>
        <div class="cmp-tags" style="margin-top:5px">
          <span class="badge b-verified">${s.badge}</span>
          <span class="badge ${meta.condColor}">${meta.cond}</span>
          <span class="badge b-gray">⭐ ${s.rating}</span>
        </div>
      </div>
    </div>
    <div class="card pad" style="margin-bottom:12px">
      <div class="kv"><span class="muted">السعر المعروض</span><b style="color:var(--blue);font-size:15px">${egp(tp)} ج.م / ${p.unit}</b></div>
      <div class="kv"><span class="muted">ضريبة القيمة</span><b>${s.vat?'شامل ض.ق.م':'+ ض.ق.م 14%'}</b></div>
      <div class="kv"><span class="muted">المسافة عنك</span><b>${s.dist} كم</b></div>
      <div class="kv"><span class="muted">مدة الضمان</span><b>${s.warranty?s.warranty+' يوم':'بدون ضمان'}</b></div>
      <div class="kv"><span class="muted">زمن التوريد</span><b>${s.eta} يوم عمل</b></div>
      <div class="kv"><span class="muted">سرعة الرد</span><b>${meta.resp}</b></div>
      <div class="kv"><span class="muted">عمليات توريد سابقة</span><b>${meta.jobs} عملية موثقة</b></div>
      <div class="kv"><span class="muted">حالة القطعة</span><b>${meta.cond}</b></div>
      <div class="kv"><span class="muted">الحالة</span><b>${condOf(s).join(' ')}</b></div>
      ${(SUPPLIER_META[sid]||{}).condType==='equiv'?`<div class="kv"><span class="muted">بديل معتمد لـ</span><b>ماستر: ${p.master||p.name}</b></div>`:''}
      <div class="kv"><span class="muted">بلد المنشأ</span><b>🌍 ${s.origin||'—'}</b></div>
      <div class="kv"><span class="muted">المخزون</span><b>${s.stock}</b></div>
    </div>
    <div style="display:flex;flex-direction:column;gap:8px">
      ${inCart?`
        <div style="display:flex;align-items:center;justify-content:center;gap:12px;background:#F0FDF4;border:1.5px solid #86EFAC;border-radius:12px;padding:10px">
          <button class="btn btn-ghost btn-sm" data-action="qty" data-pid="${pid}" data-sid="${sid}" data-d="-1">−</button>
          <b style="font-size:15px">${inCart.qty} ${p.unit}</b>
          <button class="btn btn-ghost btn-sm" data-action="qty" data-pid="${pid}" data-sid="${sid}" data-d="1">+</button>
        </div>
        <button class="btn btn-success" data-action="confirm-supplier" data-pid="${pid}" data-sid="${sid}">✓ تأكيد الاختيار — في السلة (${inCart.qty})</button>
        <button class="btn btn-danger btn-sm" data-action="remove-cart" data-pid="${pid}" data-sid="${sid}">إزالة من السلة</button>
      `:`
        <button class="btn btn-primary" data-action="confirm-supplier" data-pid="${pid}" data-sid="${sid}">✓ تأكيد هذا المورد — أضف للسلة</button>`}
      <button class="btn btn-ghost" data-action="chat-supplier" data-sid="${sid}">💬 محادثة مع المورد قبل الاختيار</button>
      <button class="btn btn-ghost" onclick="closeSheet()">رجوع للمقارنة</button>
    </div>`));
}

function sheetCompare(p,sids){
  const offers=sids.map(sid=>supplierOf(p,sid)).filter(Boolean);
  if(!offers.length){closeSheet();return;}
  const meta=s=>SUPPLIER_META[s.id]||{cond:'—',condColor:'b-gray',resp:'—'};
  const attrs=[
    {label:'السعر للقطعة',val:s=>egp(priceFor(p,s.id,1))+' ج.م',best:'min',raw:s=>priceFor(p,s.id,1)},
    {label:'مع ض.ق.م',val:s=>egp(Math.round(priceFor(p,s.id,1)*(s.vat?1:1.14)))+' ج.م',best:'min',raw:s=>priceFor(p,s.id,1)*(s.vat?1:1.14)},
    {label:'المسافة',val:s=>s.dist+' كم',best:'min',raw:s=>s.dist},
    {label:'زمن التوريد',val:s=>s.eta?s.eta+' يوم':'فوري',best:'min',raw:s=>s.eta||0},
    {label:'مدة الضمان',val:s=>s.warranty?s.warranty+' يوم':'بدون',best:'max',raw:s=>s.warranty||0},
    {label:'التقييم',val:s=>'⭐ '+s.rating,best:'max',raw:s=>s.rating},
    {label:'حالة القطعة',val:s=>meta(s).cond},
    {label:'الحالة',val:s=>condOf(s).join(' ')},
    {label:'بلد المنشأ',val:s=>s.origin||'—'},
    {label:'سرعة الرد',val:s=>meta(s).resp},
    {label:'شرائح الكمية',val:s=>s.tiers.map(t=>t[0]+'+ ← '+egp(t[1])).join(' • ')},
    {label:'المخزون',val:s=>s.stock},
    {label:'شارة التوثيق',val:s=>s.badge},
    {label:'ضريبة القيمة',val:s=>s.vat?'شامل':'+ 14%'},
  ];
  const winner=a=>{
    if(!a.best)return -1;
    let bi=0,bv=a.best==='min'?Infinity:-Infinity;
    offers.forEach((s,i)=>{const v=a.raw(s);if(a.best==='min'?v<bv:v>bv){bv=v;bi=i}});
    return bi;
  };
  const rows=attrs.map(a=>{const w=winner(a);return `<tr><td class="row-h">${a.label}</td>${offers.map((s,i)=>`<td class="${i===w?'best-cell':''}">${a.val(s)}</td>`).join('')}</tr>`;}).join('');
  openSheet(sheetWrap('⚖️ مقارنة العروض',p.name+' — '+offers.length+' موردين مختارين',
    `<div class="cmp-table-wrap"><table class="cmp-table">
      <thead><tr><th></th>${offers.map(s=>`<th class="hdr">
        <div style="font-size:11.5px;font-weight:900;line-height:1.5">${s.name}</div>
        <div style="margin:5px 0"><span class="badge b-verified">${s.badge}</span> <span class="badge ${meta(s).condColor}">${meta(s).cond}</span></div>
        <button class="btn btn-primary btn-xs" data-action="select-supplier" data-pid="${p.id}" data-sid="${s.id}">＋ أضف للسلة</button>
        <button class="btn btn-ghost btn-xs mt8" data-action="cmp-toggle" data-pid="${p.id}" data-sid="${s.id}">إزالة من المقارنة</button>
      </th>`).join('')}</tr></thead>
      <tbody>${rows}</tbody>
    </table></div>
    <div class="step-note" style="margin-top:12px">🟢 <span>الخلية الخضراء = الأفضل في هذا البند بين العروض المختارة</span></div>`));
}

function vCart(){
  if(!state.cart.length){
    return `<div class="empty" style="margin-top:40px"><span class="e-ico">🛒</span>
      سلتك فارغة<br><small style="font-size:11px">أضف قطع غيار وخامات وخدمات في سلة واحدة — سنقسم الطلب والشحن تلقائياً</small>
      <div style="margin-top:14px"><button class="btn btn-primary" data-action="goto-catalog">تصفح الكتالوج</button></div></div>`;
  }
  const bySupplier={};
  state.cart.forEach(i=>{
    const p=productById(i.productId),s=supplierOf(p,i.supplierId);
    (bySupplier[s.name]=bySupplier[s.name]||{supplier:s,items:[]}).items.push({...i,p});
  });
  const ships=shippingOptions();
  const selShip=ships.find(s=>s.id===state.shipChoice)||ships[0];
  const sub=cartSubtotal(),svc=cartServices(),ship=selShip.cost;
  const t=invoiceCalc(ship),vat=t.vat,wh=t.wh,total=t.total;

  return `
  <div class="section-title">🛒 السلة المختلطة الذكية <small>${state.cart.length} أصناف • ${Object.keys(bySupplier).length} موردين</small></div>
  ${Object.values(bySupplier).map(g=>`
    <div class="card pad mt8">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
        <b style="font-size:13px">${g.supplier.name}</b>
        <span class="badge b-verified">${g.supplier.badge}</span>
      </div>
      ${g.items.map(i=>{
        const price=priceFor(i.p,i.supplierId,i.qty);
        return `<div style="display:flex;gap:10px;align-items:center;padding:8px 0;border-top:1px solid #F1F5F9">
          <div style="width:38px;height:38px;border-radius:10px;background:#EFF6FF;display:grid;place-items:center;font-size:18px">${i.p.emoji}</div>
          <div style="flex:1;min-width:0">
            <div style="font-size:12px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${i.p.name}</div>
            <div style="font-size:10.5px;color:var(--mut)">${egp(price)} ج.م / ${i.p.unit} ${g.supplier.vat?'• شامل ض.ق.م':'• +ض.ق.م'}</div>
          </div>
          <div style="display:flex;align-items:center;gap:5px">
            <button class="btn btn-ghost btn-sm" data-action="qty" data-pid="${i.productId}" data-sid="${i.supplierId}" data-d="-1" style="min-width:26px;padding:6px">−</button>
            <b style="min-width:18px;text-align:center;font-size:13px">${i.qty}</b>
            <button class="btn btn-ghost btn-sm" data-action="qty" data-pid="${i.productId}" data-sid="${i.supplierId}" data-d="1" style="min-width:26px;padding:6px">+</button>
          </div>
          <b style="font-size:12.5px;color:var(--navy);min-width:70px;text-align:left">${egp(price*i.qty)}</b>
        </div>`;
      }).join('')}
      <div class="kv mt8"><span class="muted">إجمالي صافي قبل الضريبة</span><b>${egp(Math.round(g.items.reduce((a,i)=>a+lineNet(i),0)))} ج.م</b></div>
      <div class="step-note" style="margin-top:6px">🧾 أمر شراء مستقل لهذا المورد — يفصل التجهيز والشحن والفاتورة عن بقية السلة.</div>
    </div>`).join('')}

  <div class="section-title">🧩 خدمات مضافة للسلة</div>
  <label class="add-on-row" style="cursor:pointer">
    <input type="checkbox" data-attach="tech" ${state.attachments.tech?'checked':''} style="width:18px;height:18px">
    <span>🔧 <b>فني تركيب متزامن</b> — محجوز الآن، يتحرك أخضر بعد البوابة ( +${fmt(SERVICE_FEE.tech)} )</span>
  </label>
  <label class="add-on-row" style="background:#EFF6FF;border-color:#BFDBFE;color:#1E40AF;cursor:pointer">
    <input type="checkbox" data-attach="consult" ${state.attachments.consult?'checked':''} style="width:18px;height:18px">
    <span>👨‍🔬 <b>استشاري تغذية/جودة</b> — جلسة مراجعة بعد الاستلام ( +${fmt(SERVICE_FEE.consult)} )</span>
  </label>

  <div class="section-title">🚚 الشحن — اختر المسار الأنسب</div>
  ${ships.map(s=>`
    <div class="ship-card ${state.shipChoice===s.id?'sel':''}" data-action="ship" data-id="${s.id}">
      <div class="sh-head">
        <span class="ship-radio"></span>
        <span style="font-size:17px">${s.icon}</span>
        <div style="flex:1"><b>${s.title}</b><small>${s.sub}</small></div>
        ${s.tag?`<span class="badge ${s.id==='pickup'?'b-green':'b-blue'}">${s.tag}</span>`:''}
      </div>
      <div style="display:flex;justify-content:space-between;margin-top:9px;padding-right:28px">
        <span class="ship-eta">⏱ ${s.eta}</span>
        <span class="ship-cost">${s.cost?fmt(s.cost):'مجاني'}</span>
      </div>
    </div>`).join('')}

  <div class="card pad mt14">
    <div class="section-title" style="margin:0 0 6px">🧾 ملخص تجاري (ليس مستنداً ضريبياً)</div>
    <div class="sum-row"><span>إجمالي الأصناف صافي قبل الضريبة (${state.cart.length})</span><span>${fmt(sub)}</span></div>
    ${svc?`<div class="sum-row"><span>الخدمات المضافة (فني/استشاري)</span><span>${fmt(svc)}</span></div>`:''}
    <div class="sum-row"><span>ض.ق.م 14% <small class="muted">(على صافي البنود + الخدمات)</small></span><span>${fmt(vat)}</span></div>
    ${t.vIncl?`<div class="sum-row"><span class="muted">منها ضريبة مشمولة في أسعار ${fmt(t.vIncl)}</span><span class="muted">—</span></div>`:''}
    ${t.whOn?`
      ${t.whTots.goods?`<div class="sum-row"><span>منبع سلعي 1%</span><span style="color:var(--green)">− ${fmt(t.whTots.goods)}</span></div>`:''}
      ${t.whTots.install?`<div class="sum-row"><span>منبع مقاولات/تركيب 3%</span><span style="color:var(--green)">− ${fmt(t.whTots.install)}</span></div>`:''}
      ${t.whTots.consult?`<div class="sum-row"><span>منبع استشارات 5%</span><span style="color:var(--green)">− ${fmt(t.whTots.consult)}</span></div>`:''}`
      :`<div class="sum-row"><span class="muted">استقطاع المنبع</span><span class="muted">غير مطبَّق — يحتاج إعداد ضريبي معتمد</span></div>`}
    <div class="sum-row"><span>الشحن (${selShip.title.split(' ')[0]})</span><span>${selShip.cost?fmt(selShip.cost):'مجاني'}</span></div>
    <div class="sum-row total"><span>الإجمالي التقديري</span><b>${fmt(Math.round(total))}</b></div>
    <div style="font-size:10.5px;color:var(--mut);margin-top:8px;line-height:1.7">
      💡 كل بائع يصدر مستنده الضريبي القانوني للبنود الخاصة به؛ هذا الملخص تجميعي فقط وليس فاتورة. النسب تُدار من إعداد ضريبي معتمد وليست ثابتة في الكود.
    </div>
    <label style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:8px;font-size:11px;font-weight:700">
      <span>تطبيق نسب استقطاع المنبع (1% / 3% / 5%)</span>
      <input type="checkbox" data-set="whEnabled" ${state.settings.whEnabled?'checked':''} style="width:18px;height:18px">
    </label>
  </div>

  <button class="btn btn-success mt14" data-action="checkout" style="font-size:15px;padding:15px">
    ✅ إرسال طلب الشراء — ${Object.keys(bySupplier).length} موردين + شحن ${selShip.title.includes('مجمع')?'مجمع':'مباشر'}
  </button>
  <button class="btn btn-ghost mt8" data-action="save-draft">💾 حفظ كمسودة — أكمل لاحقاً</button>`;
}

function vOrders(){
  const orders=myOrders();
  return `
  <div class="section-title">📋 طلباتي وشحناتي <small>${orders.length} نشطة — اضغط أي طلب للتفاصيل</small></div>
  <div class="step-note" style="margin-top:0">🔒 تُعرض طلبات جهتك فقط (${esc(myOrg())}) — عزل الجهات مطبَّق من طبقة البيانات، لا بإخفاء الأزرار.</div>
  ${orders.map(o=>`
    <div class="order-card" data-action="order-detail" data-id="${o.id}" style="cursor:pointer">
      <div class="order-top">
        <b class="order-title">${o.title}</b>
        <span class="status-chip ${o.step>=3?'b-green':o.step===2?'b-blue':'b-amber'}">${o.status}</span>
      </div>
      <div class="order-meta">🔖 ${o.id} • 💰 ${fmt(o.total)} • 📅 ${o.date}<br>${o.meta}</div>
      ${o.shipping&&o.shipping.courier?`<div class="card pad" style="margin-top:9px;background:#EFF6FF;border-color:#BFDBFE;padding:9px 11px">
        <div style="font-size:11px;font-weight:800;color:#1E3A8A">👤 مندوب الشحن: ${esc(o.shipping.courier.name)} • ${esc(o.shipping.courier.role||'مندوب توصيل')}</div>
        <div style="font-size:10.5px;color:#334155;margin-top:3px">🚚 ${esc(o.shipping.supplier)}${o.shipping.courier.plate?' • لوحة '+esc(o.shipping.courier.plate):''} • <span dir="ltr">${esc(o.shipping.courier.phone)}</span></div>
        <div style="display:flex;gap:6px;margin-top:7px">
          <a class="btn btn-primary btn-sm" href="tel:${String(o.shipping.courier.phone).replace(/\s/g,'')}" style="flex:1;text-align:center;text-decoration:none;font-size:10.5px;padding:7px">📞 اتصال بالمندوب</a>
          <a class="btn btn-ghost btn-sm" href="https://wa.me/2${String(o.shipping.courier.wa||o.shipping.courier.phone).replace(/\D/g,'')}" target="_blank" rel="noopener" style="flex:1;text-align:center;text-decoration:none;font-size:10.5px;padding:7px">💬 واتساب</a>
        </div>
      </div>`:''}
      <div class="track">${o.steps.map((s,i)=>`
        <div class="tstep ${i<o.step?'done':i===o.step?'now':''}"><i></i><span>${s}</span></div>`).join('')}
      </div>
      <div style="margin-top:10px;font-size:11px;color:var(--blue);font-weight:800">عرض التفاصيل والـ OTP ←</div>
    </div>`).join('')}
  <div class="step-note">🔔 تصلك إشعارات واتساب + التطبيق عند: تأكيد المورد، خروج الشاحنة، الوصول للبوابة، وإشارة التحرك الأخضر للفني.</div>`;
}

function vBrowse(){
  const type=state.browseType;
  const title={companies:'شركات القطع والغيار الموثقة',technicians:'فنيون ومهندسو الصيانة',consultants:'الاستشاريون المتخصصون'}[type]||'';
  const items=DIRECTORY[type]||[];
  return `
  <button class="btn btn-ghost btn-sm" data-action="back-home" style="margin-bottom:10px">→ رجوع للرئيسية</button>
  <div class="section-title">${title} <small>${items.length} معتمدون في نطاقك</small></div>
  ${items.map((it,i)=>{
    if(type==='companies')return `
      <div class="lead-card">
        <div class="lead-head"><b>${it.name}</b><span class="badge b-verified">${it.verified}</span></div>
        <div class="lead-meta">🏭 ${it.cat} • 📍 ${it.zone}<br>⭐ ${it.rating} • 📦 ${it.jobs} عملية توريد سابقة<br>🏷️ ${it.specs.join(' • ')}<br><span style="color:var(--mut)">${it.badge}</span></div>
        <div class="lead-cta">
          <button class="btn btn-primary btn-sm" style="flex:1" data-action="browse-company" data-idx="${i}">تصفح عروضهم</button>
          <button class="btn btn-ghost btn-sm" data-action="chat-company" data-idx="${i}">محادثة</button>
        </div>
      </div>`;
    if(type==='technicians')return `
      <div class="lead-card">
        <div class="lead-head"><b>${it.name}</b><span class="badge ${it.avail?'b-green':'b-amber'}">${it.avail?'متاح الآن':'مشغول'}</span></div>
        <div class="lead-meta">🔧 ${it.spec}<br>⭐ ${it.rating} • 🛠 ${it.jobs} عملية • 📍 ${it.dist} كم<br>⏱ وصول متوقع: ${it.eta} • 💰 من ${fmt(it.price)}<br>🏷️ ${it.badge} • ${it.tags.join(' • ')}</div>
        <div class="lead-cta">
          <button class="btn btn-primary btn-sm" style="flex:1" data-action="book-tech" data-idx="${i}">📅 احجز موعد</button>
          <button class="btn btn-ghost btn-sm" data-action="chat-tech" data-idx="${i}">محادثة</button>
        </div>
      </div>`;
    return `
      <div class="lead-card">
        <div class="lead-head"><b>${it.name}</b><span class="badge b-verified">${it.badge}</span></div>
        <div class="lead-meta">👨‍🔬 ${it.field}<br>⭐ ${it.rating} • 💼 ${it.sessions} جلسة استشارية • 💰 من ${fmt(it.price)}<br>📍 النمط: ${it.mode}</div>
        <div class="lead-cta">
          <button class="btn btn-primary btn-sm" style="flex:1" data-action="book-consult" data-idx="${i}">📅 احجز جلسة</button>
          <button class="btn btn-ghost btn-sm" data-action="chat-consult" data-idx="${i}">محادثة</button>
        </div>
      </div>`;
  }).join('')}
  <div class="step-note">ℹ️ <span>كل فني/استشاري هنا موثق ومقيّم من عملاء سابقين — التقييمات تظهر فقط بعد إتمام طلب موثق.</span></div>`;
}

function vProfile(){
  const isF=state.role==='factory';
  const u=isF?
    {ini:'م.أ',name:'م. أحمد الشريف',role:'مدير المشتريات',org:'مصنع الدلتا للصناعات الغذائية',tax:'Tax ID: 100-234-567',since:'عضو منذ مارس 2025 • مستوى ذهبي',
     stats:[['طلبات نشطة',String(myOrders().filter(o=>o.step<o.steps.length-1).length)],['موردون في السلة',String(new Set(state.cart.map(c=>c.supplierId)).size)],['أصناف بالسلة',String(state.cart.length)]]}
   :
    {ini:'م.خ',name:'م. خالد المنصوري',role:'مدير مبيعات',org:'اتيكو للتجارة الصناعية',tax:'س.ت: 456-789-012',since:'عضو منذ يناير 2025 • مورد موثق ETA',
     stats:[['عروض مرسلة',String(DB.quotes.filter(q=>q.supplier===myOrg()).length)],['أوامر مسندة',String(myOrders().length)],['تقييم المتجر','4.8 ⭐']]};
  if(state.user){u.name=state.user.name;u.org=state.user.co;u.role=state.user.title||u.role;
    u.ini=state.user.name.split(/\s+/).filter(Boolean).slice(0,2).map(w=>w[0]).join('')||u.ini;}
  return `
  <div class="card pad" style="text-align:center;padding:22px">
    <div class="avatar" style="width:64px;height:64px;font-size:22px;margin:0 auto 12px;border-radius:20px;display:grid;place-items:center">${u.ini}</div>
    <b style="font-size:16px">${u.name}</b>
    <div class="muted" style="font-size:11.5px;margin-top:3px">${u.role} — ${u.org}</div>
    <div class="kv mt8"><span class="muted">${tr('taxNumber')}</span><b>${u.tax}</b></div>
    <div class="kv"><span class="muted">${tr('accountTypeLabel')}</span><b>🏷️ ${state.accountType||'—'}</b></div>
    ${state.userAddress?(()=>{const est=geoEstimate(state.userAddress.lat,state.userAddress.lon);return `
    <div class="kv"><span class="muted">${tr('companyAddress')}</span><b style="font-size:11px">${esc(state.userAddress.label.split(',').slice(0,3).join('،'))}</b></div>
    <div style="margin:8px 0 4px;border-radius:12px;overflow:hidden;border:1px solid var(--line)">
      <img src="https://staticmap.openstreetmap.de/staticmap.php?center=${state.userAddress.lat},${state.userAddress.lon}&zoom=13&size=700x200&markers=${state.userAddress.lat},${state.userAddress.lon},red-pushpin" style="width:100%;display:block" onerror="this.parentElement.style.display='none'">
    </div>
    <div style="font-size:10px;color:var(--mut);font-weight:700;margin-bottom:4px">📌 ${est.km} ${tr('fromRamadan')} • ⏱ ${tr('arriveIn')} ${est.eta} • 🚚 ${tr('deliveryCost')} ~${est.cost} ج.م</div>`;})():''}
    <div class="kv"><span class="muted">${u.since}</span><b></b></div>
    <div style="display:flex;gap:8px;justify-content:center;margin-top:12px;flex-wrap:wrap">
      ${u.stats.map(s=>`<span class="badge b-blue" style="font-size:11px;padding:6px 12px">${s[0]}: <b>${s[1]}</b></span>`).join('')}
    </div>
  </div>

  <div class="section-title">${tr('prefs')}</div>
  <div class="card pad">
    <div class="kv"><span class="muted">${tr('language')}</span>
      <select class="cmp-select" style="width:auto;min-width:130px;flex:0 0 auto" data-lang>
        <option value="ar" ${state.lang==='ar'?'selected':''}>العربية</option>
        <option value="en" ${state.lang==='en'?'selected':''}>English</option>
      </select>
    </div>
    <div class="kv" style="border-top:1px solid var(--line);padding-top:10px"><span class="muted">${tr('appearance')}</span>
      <button class="btn btn-ghost btn-sm" data-action="toggle-dark" id="darkBtn" style="width:auto">${state.settings.dark?tr('light'):tr('dark')}</button>
    </div>
    <div class="kv" style="border-top:1px solid var(--line);padding-top:10px"><span class="muted">${tr('whatsappNotif')}</span>
      <button class="btn btn-ghost btn-sm" data-action="wa-toggle" style="width:auto">${state.settings.whatsapp?tr('on'):tr('off')}</button>
    </div>
  </div>

  <div class="section-title">${tr('accountTitle')}</div>
  <div class="queue-row" data-action="switch-portal" style="margin-bottom:9px">
    <span class="q-ico" style="background:#FEF3C7">🔀</span>
    <span class="q-txt"><b>${tr('switchPortal')}</b><small>${state.role==='factory'?(state.lang==='en'?'Switch to Supplier portal (sales & offers)':'التحويل إلى بوابة المورد (مبيعات وعروض)'):(state.lang==='en'?'Switch to Factory portal (purchases & orders)':'التحويل إلى بوابة المصنع (مشتريات وطلبات)')}</small></span>
    <span class="q-count" style="background:var(--amber)">‹</span>
  </div>
  <div class="queue-row" data-action="gov-open" style="margin-bottom:9px;border-color:#A7F3D0;background:#F0FDF4">
    <span class="q-ico" style="background:#DCFCE7">🛡️</span>
    <span class="q-txt"><b>الأمان والصلاحيات</b><small>دورك النافذ • نطاق الوصول • سجل النشاط • ضوابط الحماية</small></span>
    <span class="q-count" style="background:var(--green)">‹</span>
  </div>
  <div class="queue-row" data-action="goto-more" style="margin-bottom:9px">
    <span class="q-ico" style="background:#EFF6FF">⚙️</span>
    <span class="q-txt"><b>${tr('settings')}</b><small>${state.lang==='en'?'Team • Permissions • Machines log • Preferences':'الفريق • الصلاحيات • سجل ماكينات الخطوط • التفضيلات'}</small></span>
    <span class="q-count" style="background:var(--blue)">‹</span>
  </div>
  <button class="queue-row" data-action="logout" style="margin-bottom:9px">
    <span class="q-ico" style="background:#FEE2E2">🚪</span>
    <span class="q-txt"><b style="color:#B91C1C">${tr('logout')}</b><small>${state.lang==='en'?'Back to sign-in screen':'العودة لشاشة تسجيل الدخول'}</small></span>
    <span class="q-count" style="background:var(--red)">‹</span>
  </button>`;
}

function vFactoryMore(){
  return `
  <div class="hero" style="background:linear-gradient(135deg,#124A8C,#0A2A5E)">
    <h2 style="font-size:17px">⚙️ إعدادات المصنع</h2>
    <p>الملف الضريبي • سجل ماكينات الخطوط • أعضاء الفريق • حدود الصلاحيات</p>
  </div>

  <div class="card pad mt14">
    <div class="kv"><span class="muted">المنشأة</span><b>مصنع الدلتا للصناعات الغذائية</b></div>
    <div class="kv"><span class="muted">السجل التجاري</span><b>104582</b></div>
    <div class="kv"><span class="muted">البطاقة الضريبية</span><b>310458209</b></div>
    <div class="kv"><span class="muted">فاتورة ETA</span><b style="color:var(--green)">✅ مفعّلة — UUID مربوط</b></div>
    <div class="kv"><span class="muted">حدود المشتريات</span><b>صلاحية حتى 50,000 ج.م — فوقها اعتماد مدير</b></div>
  </div>

  <div class="section-title">🔄 دورات الحياة <small>كل دورة حتى نهايتها وحالاتها البديلة</small></div>
  <div class="card pad" style="margin-bottom:14px">
    <div style="font-size:11.5px;color:var(--mut);line-height:1.8">دورات المشتري الست: الشراء، الشحن، التركيب، الأعطال، الطوارئ، والمطابقة المالية — وكل دورة مربوطة بدورة الطرف المقابل.</div>
    <button class="btn btn-primary btn-sm mt8" data-action="goto-lifecycle" style="width:100%">عرض دورات حياة مستنداتي</button>
  </div>

  <div class="section-title">🗺️ سجل ماكينات المصنع <small>اطلب قطع غيار لأي ماكينة بضغطة</small></div>
  <div class="card pad">
    ${MACHINE_ASSETS.map(m=>`
      <div style="padding:10px 0;border-top:1px solid #F1F5F9">
        <div style="display:flex;justify-content:space-between;align-items:center">
          <b style="font-size:12.5px">🏭 ${m.name}</b>
          <span class="badge b-blue">${m.parts}</span>
        </div>
        <div style="font-size:11px;color:var(--mut);margin-top:4px">${m.spec}</div>
        <button class="btn btn-primary btn-sm mt8" data-action="machine-parts" data-name="${esc(m.name)}" style="width:100%">⚙️ اعرض قطع الغيار المتوافقة</button>
      </div>`).join('')}
    </div>
  </div>

  <div class="section-title">👥 الفريق والصلاحيات</div>
  <div class="card pad">
    ${[['م. أحمد طارق','مدير المشتريات — كامل الصلاحيات','owner'],['م. سارة محمود','أمين مخزن وبوابة','gate'],['م. كريم فتحي','مهندس صيانة','tech']].map(u=>`
      <div style="display:flex;justify-content:space-between;align-items:center;padding:10px 0;border-top:1px solid #F1F5F9;font-size:12px">
        <span><b>${u[0]}</b><br><small class="muted">${u[1]}</small></span>
        <span style="display:flex;gap:6px;align-items:center">
          <span class="badge ${u[2]==='owner'?'b-navy':u[2]==='gate'?'b-green':'b-blue'}">${u[2]==='owner'?'مالك':u[2]==='gate'?'بوابة':'فني'}</span>
          <button class="btn btn-ghost btn-sm" data-action="edit-member" data-name="${esc(u[0])}">✏️</button>
        </span>
      </div>`).join('')}
    <button class="btn btn-ghost btn-sm mt8" data-action="invite-member" style="width:100%">+ دعوة عضو جديد بفترة صلاحية محددة</button>
  </div>

  <div class="section-title">🔔 التفضيلات</div>
  <div class="card pad">
    <label style="display:flex;justify-content:space-between;align-items:center;padding:10px 0;font-size:13px;font-weight:700">
      <span>💬 إشعارات واتساب Business</span>
      <input type="checkbox" data-set="whatsapp" ${state.settings.whatsapp?'checked':''} style="width:20px;height:20px">
    </label>
    <label style="display:flex;justify-content:space-between;align-items:center;padding:10px 0;border-top:1px solid #F1F5F9;font-size:13px;font-weight:700">
      <span>📴 العمل داخل العنبر بدون تغطية</span>
      <input type="checkbox" data-set="offline" ${state.settings.offline?'checked':''} style="width:20px;height:20px">
    </label>
    <div class="kv" style="border-top:1px solid #F1F5F9;padding-top:10px"><span class="muted">🌐 اللغة</span><b>العربية + English</b></div>
    <div class="kv"><span class="muted">🗑️ حذف الحساب</span><b style="color:var(--red);font-size:11px">أرشفة ناعمة — حفظ السجلات</b></div>
  </div>
  <div class="step-note">🔒 مكان العمل الدقيق لا يُكشف إلا للسائق/الفني المعتمد بعد الترسية —  يرون المنطقة الصناعية فقط.</div>`;
}

/* ═══════════ SUPPLIER VIEWS ═══════════ */
function vSupplierHome(){
  const suppOrders=myOrders();
  const env=supplierEnv(),ml=leadsForMe();
  const today=myOrders().reduce((a,o)=>a+(o.total||0),0);
  return `
  <div class="hero">
    <span class="h-badge">${env.hero.badge}</span>
    <p style="font-size:13.5px">${env.hero.line1}: <b style="color:#93C5FD">${egp(today)} ج.م</b> ${env.hero.line2Expr?env.hero.line2Expr():env.hero.line2}</p>
    <div class="h-meta">${env.hero.meta.map((m,i)=>`<span>${i===0?`🎯 ${ml.length} ${m.replace(/^🎯\s*/,'')}`:m}</span>`).join('')}</div>
  </div>

  ${(()=>{const t=myTrips().filter(x=>x.stage<4)[0];return t?`
  <div class="card pad" style="margin-top:12px;background:linear-gradient(135deg,#124A8C,#0066BB);border:none;color:#fff;cursor:pointer" data-action="trip-open" data-id="${t.id}">
    <div style="display:flex;justify-content:space-between;align-items:center">
      <b style="font-size:13px">🚚 رحلة جارية — ${esc(t.id)}</b>
      <span class="badge" style="background:rgba(255,255,255,.18);color:#fff">${TRIP_STAGES[t.stage]}</span>
    </div>
    <div style="font-size:11px;opacity:.9;margin-top:6px">📍 ${esc(t.pickup.split('—')[0])} ⇢ 🏁 ${esc(t.drop.split('—')[0])}</div>
    <div style="font-size:11px;opacity:.9;margin-top:3px">${tripStageOf(t).ok?'الخطوة التالية: '+tripStageOf(t).label:'🔒 '+tripStageOf(t).need}</div>
  </div>`:`<div class="card pad" style="margin-top:12px;background:#EFF6FF;border-color:#BFDBFE">
    <b style="font-size:12.5px">🚚 لا رحلة جارية الآن</b>
    <div style="font-size:11px;color:var(--mut);margin-top:4px">قدّم عرضاً على طلب نقل، وعند الترسية تبدأ الرحلة من هنا حتى إثبات التسليم.</div>
    <button class="btn btn-primary btn-sm mt8" data-action="goto-quotes" style="width:100%">طلبات النقل المتاحة</button>
  </div>`;})()}

  ${env.key==='install'?(()=>{
    const jobs=myTechOrders();const active=jobs.filter(o=>!o.tech.accepted);
    return `
    <div class="section-title">🔧 أوامر العمل الميدانية <small>${active.length} نشطة — ${jobs.filter(o=>o.tech.accepted).length} مكتملة</small></div>
    ${active.length?active.slice(0,2).map(o=>{const t=o.tech;return `
      <div class="card pad" style="margin-bottom:9px;cursor:pointer" data-action="tech-open" data-id="${o.id}">
        <div style="display:flex;justify-content:space-between;align-items:center">
          <b style="font-size:12.5px">${esc(o.id)} — ${t.visitType==='diagnosis'?'تشخيص':'تركيب'}</b>
          <span class="badge ${t.stage>=2?'b-blue':'b-amber'}">${TECH_STAGES[t.stage]}</span>
        </div>
        <div style="font-size:11px;color:var(--mut);margin-top:5px">🏭 ${esc(o.buyerOrg||'—')} • 🔧 ${esc(t.name)}<br>📦 البضاعة في الموقع: ${t.readyAt?'✅ مثبتة':'⏳ بانتظار الوصول'}</div>
        <div style="margin-top:6px;font-size:10.5px;color:${techGate(o).ok?'var(--blue)':'var(--amber)'}">${techGate(o).ok?'الخطوة: '+techGate(o).label:'🔒 '+techGate(o).need}</div>
      </div>`;}).join(''):'<div class="empty">لا أوامر عمل نشطة — تظهر هنا فور إسنادها</div>'}
    <button class="btn btn-ghost btn-sm" data-action="goto-techs2" style="width:100%">كل أوامر العمل (${jobs.length})</button>`;})():`
  <div class="section-title">🛡️ سياسة العرض والسرية</div>
  <div class="card pad">
    <div class="kv"><span class="muted">ظهور عرضك</span><b style="font-size:11.5px">للمشتري المخوّل فقط — لا يراه منافس</b></div>
    <div class="kv"><span class="muted">الطلبات المجهولة</span><b style="font-size:11.5px">تُكشف هوية المشتري بعد الترسية</b></div>
    <div class="kv"><span class="muted">تحريك الطلب</span><b style="font-size:11.5px">حتى مرحلة الشحن — والاستلام يثبته المصنع</b></div>
    <div class="kv"><span class="muted">مستحقاتك</span><b style="font-size:11.5px">تُصرف بعد مطابقة الأمر والاستلام والفاتورة</b></div>
    <button class="btn btn-primary btn-sm mt8" data-action="gov-open" style="width:100%">سجل نشاطي وصلاحياتي</button>
  </div>`}

  <div class="section-title">${env.leadsTitle} <small>${env.leadsSub}</small></div>
  <div class="card pad">
    ${ml.slice(0,2).map(l=>leadCard(l)).join('')||'<div class="empty">🎯 لا طلبات مطابقة لنشاطك حالياً</div>'}
    <button class="btn btn-ghost btn-sm" data-action="goto-leads">عرض كل الفرص (${ml.length}+)</button>
  </div>

  <div class="section-title">📊 مؤشرات سريعة</div>
  <div class="portal-grid" style="grid-template-columns:repeat(3,1fr)">
    ${env.stats.map(s=>`<button class="portal" data-action="goto-${s.view}" style="cursor:pointer"><span class="pi" style="background:#DBEAFE">${s.icon}</span><b>${s.label}<br><span style="color:${s.color};font-size:13px">${s.valueExpr?s.valueExpr():s.value}</span></b></button>`).join('')}
  </div>

  <div class="section-title">🔔 تنبيهات فورية</div>
  <div class="card pad">
    ${env.alerts.map(a=>`<div class="kv" style="cursor:pointer" data-action="goto-${a.view}"><span>${a.icon}</span><b style="font-size:12px">${a.text}</b></div>`).join('')}
  </div>

  <div class="section-title">📦 طلبات العملاء الواردة <small>${suppOrders.length} نشطة</small></div>
  <div class="card pad">
    ${suppOrders.slice(0,3).map(o=>`<div class="kv" style="cursor:pointer" data-action="order-detail" data-id="${o.id}"><span>${o.id}</span><b style="font-size:11px">${o.status} • ${fmt(o.total)}</b></div>`).join('')||'<div class="empty">لا طلبات واردة لنشاطك بعد</div>'}
  </div>
  <div class="step-note">📱 تصلك نفس التنبيهات على واتساب Business — اضغط الرابط يفتح الشاشة مباشرة.</div>`;
}
function leadCard(l0){
  const l=maskLead(l0);
  const saved=state.savedLeads.has(l.id);
  const needIcon=l.need==='شحن'?'🚚':l.need==='تركيبات'?'🔧':l.need==='فردي'?'🧑‍🔧':'📦';
  const cta=l.need==='شحن'?'قدّم عرض الشحن':l.need==='تركيبات'?'قدّم عرض الخدمة':l.need==='فردي'?'قدّم عرضك الآن':'إرسال عرض سعر';
  return `<div class="lead-card">
    <div class="lead-head"><b>${esc(l.name)}</b><span class="badge ${l.badge==='blind'?'b-amber':'b-green'}">${l.badge==='blind'?'🔒 طلب مجهول':'عميل Opt-In'}</span>${leadNeeds().length===1?`<span class="badge b-blue" style="font-size:9px">✓ مطابق: ${l.need}</span>`:''}</div>
    <div class="lead-meta">${needIcon} ${esc(l.sector)} • 📍 ${esc(l.region)}<br>🎯 ${esc(l.match)}<br><span style="color:var(--mut)">${esc(l.note)}</span></div>
    <div class="lead-cta">
      <button class="btn btn-primary btn-sm" style="flex:1" data-action="send-offer" data-id="${l.id}">${cta}</button>
      <button class="btn btn-ghost btn-sm" data-action="lead-detail" data-id="${l.id}">تفاصيل</button>
      <button class="btn btn-ghost btn-sm" data-action="save-lead" data-id="${l.id}">${saved?'★':'☆'}</button>
    </div>
  </div>`;
}
function vLeads(){
  const env=supplierEnv(),ml=leadsForMe();
  return `
  <div class="section-title">${env.leadsTitle} <small>${env.leadsSub}</small></div>
  <div class="card pad mb10">
    <div style="font-size:12px;font-weight:800;margin-bottom:4px">🗺️ خريطة الطلب الحرارية — العاشر من رمضان</div>
    <div class="heatmap">
      ${['#BAE6FD','#7DD3FC','#38BDF8','#22BBFF','#0EA5E9','#0369A1','#0C4A6E'].map((c,i)=>`<div class="hm" style="background:${c};height:${30+i*8}px">${i+2}</div>`).join('')}
    </div>
    <div style="display:flex;justify-content:space-between;font-size:9.5px;color:var(--mut);margin-top:6px"><span>السادس أكتوبر</span><span>العاشر — منخفض</span><span>العاشر — عالي</span><span>برج العرب</span></div>
    <div class="kv mt8"><span class="muted">القاعدة</span><b style="font-size:11px">لا يظهر طلب إلا إذا جمعته 5 مصانع+ — استحالة استنتاج مصنع بعينه</b></div>
  </div>
  ${ml.length?ml.map(l=>leadCard(l)).join(''):`<div class="empty">🎯 لا توجد طلبات مطابقة لنشاطك (${state.accountType||'غير محدد'}) حالياً — سنرسل لك المطابقات فوراً</div>`}
  ${env.key==='supplies'?`
  <div class="section-title">📈 بوصلة السعر المعلن</div>
  <div class="card pad">
    <div class="gauge">
      <b style="font-size:12.5px">سعرك المعلن: PLC S7-1200 — 6,850 ج.م</b>
      <div class="gauge-track"><div class="gauge-pin" data-label="أنت هنا" style="right:62%"></div></div>
      <div style="display:flex;justify-content:space-between;font-size:10px;color:var(--mut);margin-top:8px">
        <span>متوسط السوق المعلن: 6,980 ج.م</span><span style="color:var(--green);font-weight:800">✅ أقل من المتوسط 1.9%</span>
      </div>
      <div class="kv mt8"><span class="muted">مقارنة بـ 4 موردين لنفس الصنف</span><b style="font-size:11px">نطاق السعر المجهول داخل المنصة فقط — صفر scraping</b></div>
    </div>
  </div>`:`
  <div class="section-title">💡 نصيحة للمنافسة</div>
  <div class="card pad">
    <div class="kv"><span>🎯</span><b style="font-size:12px">${env.key==='shipping'?'قدّم سعراً يشمل الوقود والتأمين':'أكد سرعة الاستجابة والتوفر الجغرافي'}</b></div>
    <div class="kv"><span>⭐</span><b style="font-size:12px">التقييمات recent تؤثر مباشرة على ترتيبك في نتائج البحث</b></div>
    <div class="kv"><span>🔒</span><b style="font-size:12px">لا تشارك بيانات تواصلك خارج المنصة — المخالفات تُجمّد الحساب</b></div>
  </div>`}`;
}
function vStore(){
  const env=supplierEnv();
  if(env.key!=='supplies'){
    return `
    <div class="section-title">${env.storeTitle} — ${env.storeItems.length} خدمة منشورة</div>
    <div class="card pad">
      <div style="display:flex;gap:8px;margin-bottom:8px">
        <button class="btn btn-primary btn-sm" style="flex:1" data-action="svc-add">${env.addLabel}</button>
        <button class="btn btn-ghost btn-sm" style="flex:1" data-action="svc-upload">${env.uploadLabel}</button>
      </div>
      <div class="kv"><span class="muted">الاعتماد</span><b style="color:var(--green);font-size:11px">✅ ملف موثق — ${env.label}</b></div>
      <div class="kv"><span class="muted">التوفر</span><b style="font-size:11px;color:var(--amber)">3 خدمات تحتاج تحديث أسعار</b></div>
    </div>
    <div class="section-title">${env.storeSub}</div>
    ${env.storeItems.map(s=>`
      <div class="card pad" style="margin-bottom:9px">
        <div style="display:flex;gap:11px;align-items:center">
          <div style="width:44px;height:44px;border-radius:11px;background:#EFF6FF;display:grid;place-items:center;font-size:21px">${s.icon}</div>
          <div style="flex:1;min-width:0">
            <div style="font-size:12.5px;font-weight:800">${s.title}</div>
            <div style="font-size:10.5px;color:var(--mut)">${s.sub}</div>
          </div>
          <div style="text-align:left"><b style="color:var(--blue);font-size:13px">${s.price}</b><div style="font-size:9.5px;color:var(--mut)">${s.tag}</div></div>
        </div>
        <div style="display:flex;gap:8px;margin-top:11px">
          <button class="btn btn-ghost btn-sm" style="flex:1" data-action="svc-detail" data-id="${s.id}">عرض التفاصيل</button>
          <button class="btn btn-ghost btn-sm" style="flex:1" data-action="svc-edit" data-id="${s.id}">✏️ تعديل</button>
        </div>
      </div>`).join('')}
    <div class="step-note">💡 حدّث أسعارك وخدماتك بانتظام — العملاء يفضلون الموردين النشطين في البحث.</div>`;
  }
  return `
  <div class="section-title">${env.storeTitle} — ${SUPPLIER_OFFERS.length} صنف منشور</div>
  <div class="card pad">
    <div style="display:flex;gap:8px;margin-bottom:8px">
      <button class="btn btn-primary btn-sm" style="flex:1" data-action="add-item">${env.addLabel}</button>
      <button class="btn btn-ghost btn-sm" style="flex:1" data-action="upload-excel">${env.uploadLabel}</button>
    </div>
    <div class="kv"><span class="muted">فاتورة ETA</span><b style="color:var(--green);font-size:11px">✅ UUID: ETA-2026-88412 مرفوع</b></div>
    <div class="kv"><span class="muted">شارة المتجر</span><b style="font-size:11px">🏅 وكيل معتمد • مزوّد موثق ضريبياً</b></div>
    <div class="kv"><span class="muted">تأكيد المخزون</span><b style="font-size:11px;color:var(--amber)">12 عرضاً يحتاج تأكيد 72h</b></div>
  </div>
  <div class="section-title">${env.storeSub}</div>
  ${SUPPLIER_OFFERS.map(o=>{
    const p=productById(o.p);
    return `<div class="card pad" style="margin-bottom:9px">
      <div style="display:flex;gap:11px;align-items:center">
        <div style="width:44px;height:44px;border-radius:11px;background:#EFF6FF;display:grid;place-items:center;font-size:21px">${p.emoji}</div>
        <div style="flex:1;min-width:0">
          <div style="font-size:12.5px;font-weight:800">${p.name}</div>
          <div style="font-size:10.5px;color:var(--mut)">${p.part} • 📦 ${o.qty} ${p.unit} • ${o.stock}</div>
        </div>
        <div style="text-align:left"><b style="color:var(--blue);font-size:15px">${egp(o.price)}</b><div style="font-size:9.5px;color:var(--mut)">ج.م / ${p.unit}</div></div>
      </div>
      <div style="display:flex;gap:8px;margin-top:11px">
        <button class="btn btn-ghost btn-sm" style="flex:1" data-action="edit-offer" data-id="${o.id}">✏️ تعديل السعر/المخزون</button>
        <button class="btn btn-ghost btn-sm" style="flex:1" data-action="reconfirm" data-id="${o.id}">🔄 تأكيد 72h</button>
        <button class="btn btn-danger btn-sm" data-action="del-offer" data-id="${o.id}">🗑️</button>
      </div>
    </div>`;
  }).join('')}
  <div class="step-note">💡 العروض غير المؤكدة منذ 72 ساعة تُخفى تلقائياً من نتائج «من عنده؟» حتى إعادة تأكيد المخزون بضغطة واحدة.</div>`;
}
function vQuotes(){
  const env=supplierEnv();
  /* 🚚 شركة النقل: قائمتها هي عروض النقل المفتوحة فعلياً على الطلبات (لا طلبات شراء) */
  const items=env.key==='shipping'?openShipLeads():(env.key==='supplies'?DB.rfqs:(env.quoteItems||RFQS));
  const trips=env.key==='shipping'?myTrips():[];
  return `
  ${env.key==='shipping'?`
  <div class="card pad" style="margin-bottom:12px;background:#EFF6FF;border-color:#BFDBFE">
    <b style="font-size:12.5px">🚚 رحلاتي المسندة <small>(${trips.length})</small></b>
    ${trips.length?trips.slice(0,3).map(t=>`
      <div class="kv" style="cursor:pointer" data-action="trip-open" data-id="${t.id}">
        <span style="font-size:11.5px"><b>${esc(t.id)}</b><br><small class="muted">${esc(t.pickup.split('—')[0])} ⇢ ${esc(t.drop.split('—')[0])}</small></span>
        <b style="font-size:10.5px;color:${t.stage===4?'var(--green)':'var(--blue)'}">${TRIP_STAGES[t.stage]} ›</b>
      </div>`).join(''):'<div class="empty" style="padding:6px">لا رحلات مسندة — فز بعرض نقل لتبدأ</div>'}
    <button class="btn btn-primary btn-sm mt8" data-action="goto-trips" style="width:100%">إدارة الرحلات (${trips.length})</button>
  </div>`:''}
  <div class="section-title">${env.key==='shipping'?'🚚 طلبات النقل المتاحة':env.quotesTitle} <small>${items.length} ${env.key==='shipping'?'طلب قابل للتسعير':'نشطة'}</small></div>
  ${env.key==='shipping'
    ? (items.length?items.map(l=>{
        const rq=l.req||{};
        return `<div class="lead-card">
          <div class="lead-head"><b style="font-size:12.5px">${esc(l.match||'طلب نقل')}</b>
            <span class="badge ${l.badge==='blind'?'b-amber':'b-green'}">${l.badge==='blind'?'🔒 طلب مجهول':'عميل Opt-In'}</span></div>
          <div class="lead-meta">📍 ${esc(rq.pickup||l.region||'—')}<br>🏁 ${esc(rq.drop||'—')}<br>📦 ${esc(rq.qty||'—')} • ⏱ ${esc(rq.neededBy||'حسب الاتفاق')}
            ${rq.cargo?'<br>🧾 '+esc(rq.cargo):''}</div>
          <div class="lead-cta">
            <button class="btn btn-primary btn-sm" style="flex:1" data-action="send-offer" data-id="${l.id}">⚡ قدّم عرض الشحن</button>
            <button class="btn btn-ghost btn-sm" data-action="lead-detail" data-id="${l.id}">تفاصيل</button>
            <button class="btn btn-ghost btn-sm" data-action="chat-rfq" data-id="${l.id}">محادثة</button>
          </div>
        </div>`;}).join(''):'<div class="empty"><span class="e-ico">🚚</span>لا طلبات نقل مفتوحة حالياً</div>')
    : items.map(r=>`
    <div class="lead-card" style="${r.urgent?'border-color:#FCA5A5;background:#FFFBFB':''}">
      <div class="lead-head"><b style="font-size:12.5px">${r.title}</b><span class="badge ${r.urgent?'b-red':'b-blue'}">${r.urgent?'🚨 طارئ':env.key==='supplies'?'عرض سعر':'طلب'}</span></div>
      <div class="lead-meta">${r.from}<br>📦 ${r.qty} • ⏱ ${r.ago} • ${r.meta}</div>
      <div class="lead-cta">
        <button class="btn ${r.urgent?'btn-danger':'btn-primary'} btn-sm" style="flex:1" data-action="send-offer" data-id="${r.id}">${env.quoteBtn}</button>
        <button class="btn btn-ghost btn-sm" data-action="chat-rfq" data-id="${r.id}">محادثة</button>
      </div>
    </div>`).join('')}
  ${(()=>{
    const myCo=state.user?state.user.co:env.company;
    const sent=DB.quotes.filter(q=>q.supplier===myCo).slice(0,5);
    return sent.length?`<div class="section-title">📤 عروضي المرسلة <small>${sent.length} حديثة</small></div>
    <div class="card pad">
      ${sent.map(q=>`<div class="kv" style="cursor:pointer" data-action="quote-open" data-id="${q.id}">
        <span style="font-size:11.5px">${esc(q.title)}</span>
        <b style="font-size:11px">${q.status==='won'?'🏆 فائز — أمر صادر ›':q.status==='lost'?'تمت الترسية لمورد آخر':'قيد المراجعة'}${q.price?` • ${egp(q.price)} ج.م`:''}</b>
      </div>`).join('')}
    </div>`:'';
  })()}
  <div class="step-note">🔒 الدردشة مقيّدة بالصفقة فقط — لا يمكن مشاركة هواتف أو تحويل التعامل خارج المنصة (Anti-Disintermediation).</div>`;
}
function vSupplierMore(){
  const env=supplierEnv();
  return `
  <div class="hero">
    <h2 style="font-size:17px">${env.moreTitle}</h2>
    <p>${env.moreSub}</p>
  </div>
  <div class="card pad mt14">
    <div class="kv"><span class="muted">المنشأة</span><b>${env.company}</b></div>
    <div class="kv"><span class="muted">السجل التجاري</span><b>208914</b></div>
    <div class="kv"><span class="muted">البطاقة الضريبية</span><b>412890331</b></div>
    <div class="kv"><span class="muted">التوثيق</span><b style="color:var(--green)">✅ ${env.key==='supplies'?'ETA UUID: ETA-2026-88412':'اعتماد نشاط — '+env.label}</b></div>
    <div class="kv"><span class="muted">شارة المتجر</span><b>🏅 ${env.key==='supplies'?'وكيل معتمد • مزوّد موثق':'مورد معتمد • '+env.label}</b></div>
    <div class="kv"><span class="muted">حدود العروض</span><b>صلاحية حتى 500,000 ج.م — فوقها اعتماد مدير</b></div>
  </div>
  <div class="section-title">👥 فريق العمل</div>
  <div class="card pad">
    ${env.team.map(u=>`
      <div style="display:flex;justify-content:space-between;align-items:center;padding:10px 0;border-top:1px solid var(--line);font-size:12px">
        <span><b>${u[0]}</b><br><small class="muted">${u[1]}</small></span>
        <span class="badge ${u[2]==='owner'?'b-navy':u[2]==='sales'?'b-blue':'b-green'}">${u[2]==='owner'?'مالك':u[2]==='sales'?'مبيعات':'مخزن'}</span>
      </div>`).join('')}
    <button class="btn btn-ghost btn-sm mt8" data-action="invite-member" style="width:100%">+ دعوة عضو جديد</button>
  </div>
  <div class="section-title">💳 المستحقات والمدفوعات</div>
  <div class="card pad">
    <div class="kv"><span>📥 مستحقات مسندة</span><b style="color:var(--green)">${fmt(myOrders().reduce((a,o)=>a+(o.total||0),0))}</b></div>
    <div class="kv"><span>⏳ قيد المطابقة</span><b>تُصرف بعد تطابق الأمر والاستلام والفاتورة</b></div>
    <div class="kv"><span>🛡️ حساب الضمان</span><b>Escrow نشط عبر بوابة دفع مرخصة</b></div>
    <button class="btn btn-ghost btn-sm mt8" data-action="payouts" style="width:100%">عرض سجل المدفوعات والفواتير</button>
  </div>
  <div class="section-title">🔔 التفضيلات</div>
  <div class="card pad">
    <label style="display:flex;justify-content:space-between;align-items:center;padding:10px 0;font-size:13px;font-weight:700">
      <span>💬 إشعارات واتساب Business</span>
      <input type="checkbox" data-set="whatsapp" ${state.settings.whatsapp?'checked':''} style="width:20px;height:20px">
    </label>
    <label style="display:flex;justify-content:space-between;align-items:center;padding:10px 0;border-top:1px solid var(--line);font-size:13px;font-weight:700">
      <span>📴 العمل داخل العنبر بدون تغطية</span>
      <input type="checkbox" data-set="offline" ${state.settings.offline?'checked':''} style="width:20px;height:20px">
    </label>
  </div>`;
}

/* ═══════════ مركز الأمان والصلاحيات (واجهة إنتاجية) ═══════════ */
const SEC_FEATURES=[
  ['🏢','عزل بيانات الجهات','كل طلب وعرض ومستحق مرتبط بجهتك — لا تُعرض مستندات جهة أخرى داخل حسابك.'],
  ['🔒','سرية هوية الطلبات','في طلبات التسعير المجهولة تُخفى هوية المشتري والمنطقة الدقيقة وحد الميزانية حتى الترسية.'],
  ['🧾','سرية العروض','المورد يرى عرضه فقط على الطلب؛ المشتري المخوّل هو من يرى كل العروض ويقارنها.'],
  ['👷','اعتماد هندسي للتوافق','لا تُمنح شارة «متوافق» تلقائياً — يلزم مراجعة مهندس معتمد موثقة بالاسم والتاريخ والنطاق.'],
  ['🧪','سلامة بطاقات المواد','الرموز الكيميائية وأرقام القطع والملفات الفنية مطابقة لمرجع المصنع وتُرفق بشهادات التشغيلة.'],
  ['🛡️','صلاحيات حسب الدور','الترسية واعتماد الميزانية وإصدار كود الاستلام وإغلاق الاستلام مقصورة على الدور المخوّل.'],
  ['🔐','كود استلام أحادي','كود التسليم مرتبط بالشحنة والمستلم، بمهلة زمنية وعدد محاولات محدود، ويُستهلك مرة واحدة ولا يظهر للناقل.'],
  ['📑','تطابق ثلاثة أطراف','أمر الشراء + محضر الاستلام والفحص + فاتورة البائع — قبل أي سداد أو إغلاق مالي.'],
  ['🧮','أساس ضريبي موحّد','المقارنة والفاتورة على صافي قبل الضريبة مع ض.ق.م منفصلة، والاستقطاع لا يُطبق إلا وفق إعداد ضريبي معتمد.'],
  ['📦','حدود الشراء','الحد الأدنى ومضاعفات العبوة وتوفر المخزون تُفرض قبل إنشاء أمر الشراء.'],
  ['🚚','مسؤولية الشحن','طلب النقل يُنشأ عند وجود بضاعة ومسار نقل فعلي فقط، بنقاط تحميل وتسليم صحيحة.'],
  ['🗂️','سجل نشاط كامل','كل إجراء حساس يُسجَّل بمن نفّذه ودوره وتاريخه والمستند المتأثر.'],
];

const ACT_LABEL={'order.step':'تحديث مرحلة أمر شراء','otp.issue':'إصدار كود استلام','delivery.confirmed':'تأكيد استلام شحنة','po.approve':'اعتماد أمر شراء','checkout':'إصدار أوامر شراء','quote.submit':'تقديم عرض سعر','quote.award':'ترسية عرض'};
function sheetGovernance(){
  const k=myRoleKey();
  const perms=PERMS[k]||[];
  const PERM_LABEL={
    '*':'كل الصلاحيات','order.read':'عرض أوامر جهتك','order.approve':'اعتماد الميزانية','cart.edit':'إنشاء طلبات الشراء',
    'rfq.create':'طرح طلبات تسعير','quote.award':'ترسية العروض','ship.award':'ترسية الشحن','product.read':'الكتالوج والأسعار',
    'receipt.confirm':'الاستلام وإصدار كود التسليم','order.advance.tech':'اعتماد التنفيذ الفني',
    'lead.read':'استعراض الطلبات المطابقة','quote.create':'تقديم العروض','quote.read.own':'عرض أسعارك',
    'order.read.own':'أوامر جهتك','order.advance.own':'تحديث مراحل التجهيز','shipment.assign':'إسناد الرحلات',
    'trip.read.own':'رحلاتك المسندة','proof.submit':'إثباتات التسليم',
  };
  const audit=(DB.audit||[]).slice(-10).reverse();
  const scope={
    'factory.owner':'كامل صلاحيات المنشأة والميزانية والاعتمادات',
    'factory.buyer':'المشتريات والمقارنة والترسية داخل الحد المعتمد',
    'factory.storekeeper':'الاستلام والبوابة وإصدار كود التسليم',
    'factory.tech':'التقييم الفني وسجل الأصول — دون أسعار أو اعتماد مالي',
    'supplier.sales':'الفرص والعروض الخاصة بشركتك',
    'supplier.ops':'التجهيز والشحن وتنفيذ أوامر عملائك',
    'supplier.driver':'رحلاتك المسندة وإثباتات التسليم فقط',
  }[k]||'—';
  openSheet(sheetWrap('🛡️ الأمان والصلاحيات','الدور النافذ • نطاق الوصول • سجل النشاط',
    `<div class="card pad" style="margin-bottom:10px">
      <div class="kv"><span class="muted">الجهة</span><b style="font-size:11.5px">${esc(myOrg())}</b></div>
      <div class="kv"><span class="muted">الدور</span><b style="font-size:11.5px;color:var(--blue)">${ROLE_LABEL[k]||'—'}</b></div>
      <div class="kv"><span class="muted">نطاق الوصول</span><b style="font-size:11px">${scope}</b></div>
      <div class="kv"><span class="muted">سياسة الأذونات</span><b style="font-size:11px">المنع افتراضياً — كل إجراء يُفحص بدوره ونطاقه</b></div>
      <div style="margin-top:8px;display:flex;flex-wrap:wrap;gap:5px">
        ${perms.map(x=>`<span class="badge ${x==='*'?'b-green':'b-blue'}" style="font-size:9.5px">✓ ${PERM_LABEL[x]||x}</span>`).join('')||'<span class="badge b-gray">وصول محدود</span>'}
      </div>
    </div>
    <div class="card pad" style="margin-bottom:10px">
      <b style="font-size:12.5px">🧾 سجل النشاط</b>
      ${audit.length?audit.map(x=>`<div class="kv" style="font-size:10.5px"><span>${new Date(x.at).toLocaleString('ar-EG')}</span><b style="font-size:10.5px">${esc(ACT_LABEL[x.action]||x.action)}${x.order?' • '+esc(x.order):''}${x.group?' • '+esc(x.group):''} — ${esc(ROLE_LABEL[x.role]||x.by||'—')}</b></div>`).join(''):'<div class="empty" style="padding:8px">لا إجراءات مسجلة بعد</div>'}
    </div>
    <div class="card pad">
      <b style="font-size:12.5px">✅ ضوابط الحماية والمطابقة</b>
      ${SEC_FEATURES.map(f=>`<div style="display:flex;gap:8px;padding:7px 0;border-top:1px solid var(--line);font-size:10.8px;line-height:1.7">
        <span style="flex-shrink:0">${f[0]}</span><span><b>${esc(f[1])}</b> — ${esc(f[2])}</span></div>`).join('')}
    </div>
    <button class="btn btn-ghost mt10" onclick="closeSheet()">إغلاق</button>`));
}

/* ═══════════ SHEET BUILDERS ═══════════ */
function sheetNotifications(){
  const list=notifsForMe();
  openSheet(sheetWrap('🔔 مركز الإشعارات',`${list.filter(n=>n.unread).length} غير مقروءة`,
    (list.length?list.map((n,i)=>`
      <div data-action="notif-detail" data-idx="${i}" style="display:flex;gap:12px;padding:12px 0;border-top:1px solid var(--line);cursor:pointer;${n.unread?'background:rgba(0,102,187,.07);border-radius:10px;padding:12px':''}">
        <span style="font-size:22px">${n.icon}</span>
        <div style="flex:1">
          <div style="font-size:12.5px;font-weight:800;color:var(--txt)">${n.title}</div>
          <div style="font-size:11px;color:var(--mut);margin-top:3px">${n.sub}</div>
          <div style="font-size:9.5px;color:var(--mut);opacity:.7;margin-top:4px">${n.time} ${n.unread?'• <b style="color:var(--blue)">جديد</b>':''}</div>
          <div style="font-size:10px;color:var(--blue);font-weight:800;margin-top:5px">📡 اضغط لعرض المستند والتتبع ←</div>
        </div>
        ${n.unread?'<span style="width:9px;height:9px;border-radius:50%;background:var(--blue);align-self:center"></span>':''}
      </div>`).join(''):'<div class="empty">لا إشعارات جديدة</div>')+
    `<div class="step-note" style="margin-top:10px">📡 كل إشعار يفتح المستند الخاص به على بطاقة التتبع والتايم لاين — من المرحلة الحالية حتى التسليم.</div>
     <button class="btn btn-ghost mt14" data-action="notif-read-all">تحديد كل إشعاراتي كمقروءة</button>
     <div class="step-note" style="margin-top:6px">🔒 القراءة تخص مستلمها فقط — لا تُغيّر حالة إشعارات جهة أخرى.</div>`));
}
/* ═══ تفاصيل الإشعار — فتح كامل مع إجراء ذكي حسب المحتوى ═══ */
function sheetNotifDetail(idx){
  const n=notifsForMe()[idx];if(!n)return;
  n.unread=false;saveDB();
  const ref=n.ref||null;
  /* المستند المرتبط: من الإشعار أو من الرحلة نفسها (TRP → orderId) */
  let linkedOrder=null;
  if(n.ref&&n.ref.kind==='trip'){const rt=(DB.trips||[]).find(x=>x.id===n.ref.id);linkedOrder=rt&&rt.orderId?DB.orders.find(o=>o.id===rt.orderId):null;}
  const poMatch=((n.title+' '+n.sub)+' '+((n.ref&&n.ref.id)||'')).match(/PO-[A-Za-z0-9-]+/);
  const tripMatch=(n.title+' '+n.sub).match(/TRP-\d+/);
  const fallbackOrder=poMatch?DB.orders.find(o=>o.id===poMatch[0]):null;
  const fallbackTrip=tripMatch?(DB.trips||[]).find(x=>x.id===tripMatch[0]):null;
  const liveOrder=ref&&ref.kind==='order'?DB.orders.find(o=>o.id===ref.id):(fallbackOrder||linkedOrder);
  const liveTrip=ref&&ref.kind==='trip'?fallbackTrip:(liveOrder?orderShipTrips(liveOrder)[0]:fallbackTrip);
  const target=liveOrder||liveTrip;
  let link=n.link||'';
  const txt=n.title+n.sub;
  if(!link&&!target){
    if(/ترسية|فائز|أمر شراء/.test(txt))link=state.role==='factory'?'quotes':'orders';
    else if(/عرض|RFQ|طلب تسعير|منافس/.test(txt))link=state.role==='factory'?'quotes':'leads';
    else if(/بلاغ|فني|طلب جديد/.test(txt))link='leads';
    else if(/تقييم|مخزون/.test(txt))link='store';
    else if(/ETA|ضريب|توثيق/.test(txt))link='profile';
    else if(/شحنة|الشحن|توصيل|البوابة|رحلة/.test(txt))link='orders';
  }
  const LINK_LABEL={quotes:'💰 العروض الواردة',leads:'🎯 الرادار والطلبات',orders:'📦 طلباتي',store:'🏪 متجري',profile:'⚙️ حسابي',trips:'🚚 رحلاتي'};
  const LINK_ICON={quotes:'💰',leads:'🎯',orders:'📦',store:'🏪',profile:'⚙️',trips:'🚚'};
  /* زر واحد واضح: افتح المستند وشوف واصل لفين */
  let btn='';
  if(liveOrder){
    const mine=myOrders().includes(liveOrder)||(liveOrder.tech&&myTechOrders().includes(liveOrder));
    btn=mine
      ?`<button class="btn btn-primary" data-action="notif-track" data-order="${liveOrder.id}">📡 فتح الطلب وتتبع الشحنة مباشرة</button>`
      :`<div class="step-note" style="background:#FFFBEB;border-color:#FDE68A;color:#92400E">🔒 هذا المستند مسند لجهة أخرى — لا يُعرض لك.</div>`;
  }else if(liveTrip){
    const canOpen=liveTrip.supplier===myOrg()||state.role==='factory';
    btn=canOpen
      ?`<button class="btn btn-primary" data-action="notif-track" data-trip="${liveTrip.id}">📡 فتح الرحلة ${esc(liveTrip.id)} وتتبعها مباشرة</button>`
      :`<div class="step-note" style="background:#FFFBEB;border-color:#FDE68A;color:#92400E">🔒 هذه الرحلة تخص ناقلاً آخر.</div>`;
  }else if(link){
    btn=`<button class="btn btn-primary" data-action="notif-go" data-link="${link}">${LINK_ICON[link]||'➡️'} ${LINK_LABEL[link]||'فتح'}</button>`;
  }
  /* لقطة الحالة الحالية داخل الإشعار نفسه */
  let snap='';
  if(liveOrder){
    snap=`<div class="card pad" style="margin-bottom:10px;background:#F8FBFF;border-color:#BFDBFE">
      <b style="font-size:12px">📦 ${esc(liveOrder.id)} — ${esc(liveOrder.status)}</b>
      <div class="kv" style="margin-top:6px"><span class="muted">القيمة</span><b style="font-size:11px">${fmt(liveOrder.total)}</b></div>
      ${liveOrder.shipping?`<div class="kv"><span class="muted">الناقل</span><b style="font-size:11px">${esc(liveOrder.shipping.supplier)}</b></div>`:''}
      ${liveOrder.shipping&&liveOrder.shipping.courier?`<div class="kv"><span class="muted">مندوب الشحن</span><b style="font-size:11px">${esc(liveOrder.shipping.courier.name)} • <span dir="ltr">${esc(liveOrder.shipping.courier.phone)}</span></b></div>`:''}
      <div class="track" style="margin-top:10px">${liveOrder.steps.map((st,i)=>`<div class="tstep ${i<liveOrder.step?'done':i===liveOrder.step?'now':''}"><i></i><span>${st}</span></div>`).join('')}</div>
    </div>`;
  }
  if(liveTrip&&canSeeTimeline('ship')){
    snap+=`<div class="card pad" style="margin-bottom:10px;background:#F8FBFF;border-color:#BFDBFE">
      <div style="display:flex;justify-content:space-between;align-items:center">
        <b style="font-size:12px">📡 ${esc(liveTrip.id)}</b>
        <span class="badge ${liveTrip.stage>=4?'b-green':liveTrip.stage>=2?'b-blue':'b-amber'}">${TRIP_STAGES[liveTrip.stage]}</span>
      </div>
      <div class="track" style="margin-top:10px">${TRIP_STAGES.map((st,i)=>`<div class="tstep ${i<liveTrip.stage?'done':i===liveTrip.stage?'now':''}"><i></i><span>${st}</span></div>`).join('')}</div>
      <div style="font-size:11px;color:#1E40AF;margin-top:8px;font-weight:700">➡️ ${liveTrip.stage>=4?'مكتملة ومُثبت استلامها':(tripStageOf(liveTrip).ok?tripStageOf(liveTrip).label:'بانتظار الخطوة التالية من الناقل')}</div>
      ${liveTrip.courier?`<div style="font-size:10.5px;color:var(--mut);margin-top:5px">👤 ${esc(liveTrip.courier.name)} • <span dir="ltr">${esc(liveTrip.courier.phone)}</span></div>`:''}
    </div>`;
  }
  openSheet(sheetWrap(n.icon+' تفاصيل الإشعار',n.time||'الآن',
    `<div class="card pad" style="margin-bottom:12px">
      <div style="font-size:15px;font-weight:900">${n.title}</div>
      <div style="font-size:12.5px;color:var(--mut);margin-top:8px;line-height:1.8">${n.sub||'—'}</div>
      <div class="divider"></div>
      <div class="kv"><span class="muted">الحالة</span><b style="font-size:11px">مقروء الآن</b></div>
      <div class="kv"><span class="muted">الوقت</span><b style="font-size:11px">${n.time||'—'}</b></div>
    </div>
    ${snap}
    ${btn}
    <button class="btn btn-ghost mt8" onclick="closeSheet();sheetNotifications()">← العودة للإشعارات</button>`));
}
function sheetScan(){
  openSheet(sheetWrap('⌗ مسح باركود / QR',
    'وجّه الكاميرا نحو باركود القطعة أو QR_code الماكينة — سيُملأ البحث تلقائياً',
    `<div style="background:#0A2A5E;border-radius:16px;height:200px;display:grid;place-items:center;position:relative;overflow:hidden">
       <div style="position:absolute;inset:20px;border:2px dashed rgba(56,189,248,.5);border-radius:12px"></div>
       <div style="text-align:center;color:#9DB8D9;font-size:12px">📷 وجّه الكاميرا إلى باركود القطعة أو QR الخط<br><small style="font-size:10px">(الإنتاج: ML Kit Barcode Scanning)</small></div>
     </div>
     <button class="btn btn-primary mt14" data-action="scan-result">📷 التقاط الباركود</button>`));
}
function urgPhotosHTML(){
  const f=state.urgentFlow,photos=f.photos||[];
  return `
    <label style="font-size:11.5px;font-weight:800;color:var(--mut);display:block;margin-top:12px">صور العطل <small>(حتى صورتين — الصورة توضح المشكلة أسرع من الوصف)</small></label>
    <div style="display:flex;gap:10px;margin-top:8px">
      ${[0,1].map(i=>{
        const ph=photos[i];
        return ph?
          `<div style="position:relative;width:88px;height:88px;border-radius:12px;overflow:hidden;border:1.5px solid var(--line);flex-shrink:0">
             <img src="${ph}" style="width:100%;height:100%;object-fit:cover">
             <button data-action="urg-photo-del" data-idx="${i}" style="position:absolute;top:3px;left:3px;background:rgba(0,0,0,.65);color:#fff;border:none;border-radius:8px;width:20px;height:20px;font-size:10px;line-height:1">✕</button>
           </div>`
          :`<label style="width:88px;height:88px;border:1.5px dashed var(--line);border-radius:12px;display:grid;place-items:center;font-size:10.5px;color:var(--mut);cursor:pointer;text-align:center;flex-shrink:0;background:#FAFBFD">
             📷<br>صورة ${i+1}<input type="file" accept="image/*" data-urg-photo style="display:none">
           </label>`;
      }).join('')}
    </div>`;
}
function sheetUrgent(){
  state.urgentFlow={type:null,spec:null,sub:null,part:null,desc:'',ptrack:'parts',pcat:'كل القطع',photos:[]};
  openSheet(sheetWrap('🚨 بلاغ طوارئ — قسم الطلبات الفورية',
    'خط إنتاجك واقف؟ اختر نوع الطلب — قطع غيار فورية، فني ميداني، أو مهندس متخصص',
    `<div style="display:flex;flex-direction:column;gap:10px">
      ${URG_TYPES.map(t=>`
        <button class="offer-row" data-action="urg-type" data-id="${t.id}" style="width:100%;text-align:right">
          <div class="offer-rank" style="font-size:18px">${t.icon}</div>
          <div class="offer-main">
            <div class="offer-name">${t.title}</div>
            <div class="offer-mini">${t.sub}</div>
          </div>
          <span style="color:var(--mut);font-size:16px">‹</span>
        </button>`).join('')}
      <div class="step-note">⚡ <span>الطلبات العاجلة لها أولوية في الترتيب — الفني لا يتحرك إلا بعد تأكيد وصول القطع للبوابة</span></div>
    </div>`));
}
function sheetUrgentParts(){
  const f=state.urgentFlow;
  const tracks=[{id:'parts',label:'⚙️ قطع غيار'},{id:'mro',label:'🧰 MRO'},{id:'raw',label:'🧪 خامات'},{id:'machines',label:'🏭 ماكينات'}];
  const cats=CATEGORIES[f.ptrack]||['كل القطع'];
  const prods=PRODUCTS.filter(p=>p.track===f.ptrack&&(f.pcat==='كل القطع'||p.cat===f.pcat));
  const p=prods.find(x=>x.id===f.part);
  openSheet(sheetWrap('⚙️ قطع غيار فورية',
    'حدد القطعة هرميًا — عند الإرسال يُشعَر كل الموردين المحتملين (القطعة + بدائلها)',
    `<div class="card pad" style="margin-bottom:12px">
      <div class="kv"><span class="muted">الموقع</span><b>خط التعبئة 2 — العاشر</b></div>
      <div class="kv"><span class="muted">الأولوية</span><b style="color:var(--red)">عاجل — كل ساعة توقف = خسارة</b></div>
    </div>
    <label style="font-size:11.5px;font-weight:800;color:var(--mut)">القسم</label>
    <select class="cmp-select" data-urg="ptrack" style="width:100%;margin-top:6px">
      ${tracks.map(t=>`<option value="${t.id}" ${f.ptrack===t.id?'selected':''}>${t.label}</option>`).join('')}
    </select>
    <label style="font-size:11.5px;font-weight:800;color:var(--mut);display:block;margin-top:10px">القسم الفرعي</label>
    <select class="cmp-select" data-urg="pcat" style="width:100%;margin-top:6px">
      ${cats.map(c=>`<option ${f.pcat===c?'selected':''}>${c}</option>`).join('')}
    </select>
    <label style="font-size:11.5px;font-weight:800;color:var(--mut);display:block;margin-top:10px">القطعة المطلوبة</label>
    <select class="cmp-select" data-urg="part" style="width:100%;margin-top:6px">
      <option value="">— اختر القطعة (${prods.length}) —</option>
      ${prods.map(x=>`<option value="${x.id}" ${f.part===x.id?'selected':''}>${x.emoji} ${x.name}</option>`).join('')}
    </select>
    ${p?`<div class="step-note" style="margin-top:10px">📦 <span><b>${p.name}</b> — عند الإرسال سيصل إشعار فوري لـ <b>${p.suppliers.length} موردين</b> + موردو البدائل</span></div>`:''}
    ${p?`
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:12px">
      <div><label style="font-size:11px;font-weight:800;color:var(--mut)">الكمية المطلوبة</label><input data-urg-in="qty" type="number" min="1" value="${f.qty||''}" placeholder="عدد القطع" style="${inpSt};margin-top:4px"></div>
      <div><label style="font-size:11px;font-weight:800;color:var(--mut)">موعد التسليم</label><select class="cmp-select" data-urg="neededBy" style="width:100%;margin-top:4px"><option value="">— اختر —</option><option ${f.neededBy==='فوري'? 'selected':''}>فوري — اليوم</option><option ${f.neededBy==='24 ساعة'? 'selected':''}>خلال 24 ساعة</option><option ${f.neededBy==='48–72 ساعة'? 'selected':''}>خلال 48–72 ساعة</option><option ${f.neededBy==='أسبوع'? 'selected':''}>خلال أسبوع</option></select></div>
    </div>
    <label style="font-size:11.5px;font-weight:800;color:var(--mut);display:block;margin-top:10px">المعدة / الخط المتأثر</label>
    <select class="cmp-select" data-urg="machine" style="width:100%;margin-top:6px"><option value="">— اختر المعدة —</option>${MACHINE_ASSETS.map(m=>`<option ${f.machine===m.name?'selected':''}>${m.name}</option>`).join('')}</select>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px">
      <div><label style="font-size:11px;font-weight:800;color:var(--mut)">حد أقصى للميزانية (ج.م)</label><input data-urg-in="budget" type="number" value="${f.budget||''}" placeholder="مثال: 50000" style="${inpSt};margin-top:4px"></div>
      <div><label style="font-size:11px;font-weight:800;color:var(--mut)">طريقة الدفع</label><select class="cmp-select" data-urg="payment" style="width:100%;margin-top:4px"><option value="">— اختر —</option><option ${f.payment==='نقدي عند الاستلام'? 'selected':''}>نقدي عند الاستلام</option><option ${f.payment==='تحويل بنكي'? 'selected':''}>تحويل بنكي</option><option ${f.payment==='آجل ETA'? 'selected':''}>آجل ETA (30 يوم)</option></select></div>
    </div>`:''}
    <label style="font-size:11.5px;font-weight:800;color:var(--mut);display:block;margin-top:12px">وصف مختصر للمشكلة <small>(اختياري)</small></label>
    <textarea id="urgDesc" data-urg-desc rows="3" placeholder="مثال: المحرك وقف بعد صوت طقطقة…" style="width:100%;margin-top:6px;padding:12px;border:1.5px solid var(--line);border-radius:12px;font-family:inherit;font-size:12.5px;resize:vertical">${f.desc||''}</textarea>
    <button class="btn btn-ghost btn-sm mt8" data-action="urg-voice" id="urgVoiceBtn" style="width:100%">🎤 وصف صوتي → يتحول لنص</button>
    ${urgPhotosHTML()}
    <button class="btn btn-danger mt14" data-action="urgent-submit" ${f.part?'':'disabled'}>🚀 إرسال — إشعار كل الموردين المحتملين</button>
    <button class="btn btn-ghost btn-sm mt8" data-action="urgent-back">→ رجوع للأنواع</button>`));
}
function sheetUrgentPartsSent(){
  const f=state.urgentFlow,p=productById(f.part);
  if(!p){closeSheet();return;}
  ensureMarketOffers(p);
  const sups=[];const seen=new Set();
  const addSup=s=>{if(s&&!seen.has(s.id+s.name)){seen.add(s.id+s.name);sups.push(s);}};
  p.suppliers.forEach(addSup);
  (p.alts||[]).forEach(a=>{const ap=productById(a.id);if(ap){ensureMarketOffers(ap);ap.suppliers.slice(0,3).forEach(addSup);}});
  const shown=sups.slice(0,6);
  openSheet(sheetWrap('✅ تم إرسال البلاغ — قطع غيار فورية',
    `«${p.name}» — أُرسل إشعار فوري لـ ${sups.length} مورد محتمل`,
    `<div class="card pad" style="margin-bottom:12px;background:#ECFDF5;border-color:#A7F3D0">
      <div class="kv"><span class="muted">القطعة</span><b style="font-size:11px">${p.name}</b></div>
      ${f.desc?`<div class="kv" style="align-items:flex-start"><span class="muted">الوصف</span><b style="font-size:11px;text-align:left;max-width:60%">${esc(f.desc)}</b></div>`:''}
      ${(f.photos&&f.photos.length)?`<div class="kv"><span class="muted">صور العطل</span><b>📷 ${f.photos.length} صورة مرفقة</b></div>`:''}
      <div class="kv"><span class="muted">الموردون المُشعَرون</span><b style="color:var(--green)">${sups.length} مورد (القطعة + ${p.alts?p.alts.length:0} بدائل)</b></div>
    </div>
    <div class="section-title" style="font-size:13px;margin-top:0">📡 من استلم الإشعار:</div>
    ${shown.map(s=>`<div class="lead-card" style="padding:10px 13px;margin-bottom:8px;display:flex;align-items:center;gap:10px">
      <span style="font-size:18px">📦</span>
      <div style="flex:1"><b style="font-size:12px">${s.name}</b><div class="lead-meta" style="margin-top:2px">${s.badge} • 📍 ${s.dist} كم • ⭐ ${s.rating}</div></div>
      <span class="badge b-green">تم الإشعار ✓</span>
    </div>`).join('')}
    ${sups.length>shown.length?`<div style="font-size:11px;color:var(--mut);text-align:center;margin-bottom:8px">+ ${sups.length-shown.length} موردين آخرين</div>`:''}
    <div class="step-note">⏱ <span>كل مورد سيقدم عرضه بناءً على المخزون والسعر — ستصلك العروض داخل التطبيق مع إشعار مختصر — يمكنك المقارنة في صفحة الطلب.</span></div>
    <button class="btn btn-primary mt14" data-action="urg-view-offers">📂 تصفح العروض والمقارنة الآن</button>
    <button class="btn btn-ghost btn-sm mt8" onclick="closeSheet()">إغلاق</button>`));
}
function sheetUrgentSpec(){
  const f=state.urgentFlow,specs=URG_SPECS[f.type]||[];
  const spec=specs.find(s=>s.id===f.spec);
  const people=f.type==='tech'?TECHNICIANS:CONSULTANTS;
  const ready=people.filter(p=>p.avail!==false).length||people.length;
  openSheet(sheetWrap(f.type==='tech'?'🔧 طلب فني':'👨‍🔬 طلب مهندس',
    'حدد التخصص ثم التخصص الدقيق — reaching المتاحين الآن ليقدموا عروضهم',
    `<div class="card pad" style="margin-bottom:12px">
      <div class="kv"><span class="muted">الموقع</span><b>خط التعبئة 2 — العاشر</b></div>
      <div class="kv"><span class="muted">متاحون الآن</span><b style="color:var(--green)">🟢 ${ready} مختصين في نطاقك</b></div>
    </div>
    <label style="font-size:11.5px;font-weight:800;color:var(--mut)">التخصص</label>
    <select class="cmp-select" data-urg="spec" style="width:100%;margin-top:6px">
      <option value="">— اختر التخصص —</option>
      ${specs.map(s=>`<option value="${s.id}" ${f.spec===s.id?'selected':''}>${s.label}</option>`).join('')}
    </select>
    ${spec?`
    <label style="font-size:11.5px;font-weight:800;color:var(--mut);display:block;margin-top:12px">التخصص الدقيق</label>
    <select class="cmp-select" data-urg="sub" style="width:100%;margin-top:6px">
      <option value="">— اختر التخصص الدقيق —</option>
      ${spec.subs.map(s=>`<option ${f.sub===s?'selected':''}>${s}</option>`).join('')}
    </select>`:''}
    ${f.sub?`
    <label style="font-size:11.5px;font-weight:800;color:var(--mut);display:block;margin-top:10px">المعدة / الخط المتأثر</label>
    <select class="cmp-select" data-urg="machine" style="width:100%;margin-top:6px"><option value="">— اختر المعدة —</option>${MACHINE_ASSETS.map(m=>`<option ${f.machine===m.name?'selected':''}>${m.name}</option>`).join('')}</select>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px">
      ${f.type==='tech'?`<div><label style="font-size:11px;font-weight:800;color:var(--mut)">تكلفة التوقف / ساعة (ج.م)</label><input data-urg-in="downtime" type="number" value="${f.downtime||''}" placeholder="مثال: 8000" style="${inpSt};margin-top:4px"></div>`:''}
      <div><label style="font-size:11px;font-weight:800;color:var(--mut)">قطع غيار متوفرة؟</label><select class="cmp-select" data-urg="partsAvail" style="width:100%;margin-top:4px"><option value="">— اختر —</option><option ${f.partsAvail==='نعم — كاملة'? 'selected':''}>نعم — كاملة</option><option ${f.partsAvail==='جزئياً'? 'selected':''}>جزئياً</option><option ${f.partsAvail==='لا — أحتاج فني'? 'selected':''}>لا — أحتاج فني</option></select></div>
    </div>
    <label style="font-size:11.5px;font-weight:800;color:var(--mut);display:block;margin-top:10px">الموعد المفضل للزيارة / المراجعة</label>
    <select class="cmp-select" data-urg="visitWindow" style="width:100%;margin-top:6px"><option value="">— اختر —</option><option ${f.visitWindow==='فوراً — طوارئ'? 'selected':''}>فوراً — طوارئ</option><option ${f.visitWindow==='اليوم'? 'selected':''}>اليوم</option><option ${f.visitWindow==='غداً'? 'selected':''}>غداً</option><option ${f.visitWindow==='هذا الأسبوع'? 'selected':''}>هذا الأسبوع</option></select>
    ${f.type==='eng'?`
    <label style="font-size:11.5px;font-weight:800;color:var(--mut);display:block;margin-top:10px">نطاق العمل المطلوب</label>
    <textarea data-urg-in="scope" rows="2" placeholder="مثال: مراجعة كفاءة طاقة + تقرير تحسين + خطة تنفيذ" style="width:100%;margin-top:6px;padding:12px;border:1.5px solid var(--line);border-radius:12px;font-family:inherit;font-size:12.5px;resize:vertical">${f.scope||''}</textarea>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px">
      <div><label style="font-size:11px;font-weight:800;color:var(--mut)">المخرجات المطلوبة</label><select class="cmp-select" data-urg="deliverables" style="width:100%;margin-top:4px"><option value="">— اختر —</option><option ${f.deliverables==='تقرير فني'? 'selected':''}>تقرير فني</option><option ${f.deliverables==='خطة تنفيذ'? 'selected':''}>خطة تنفيذ</option><option ${f.deliverables==='تدريب فريق'? 'selected':''}>تدريب فريق</option><option ${f.deliverables==='كل ما سبق'? 'selected':''}>كل ما سبق</option></select></div>
      <div><label style="font-size:11px;font-weight:800;color:var(--mut)">الجدول الزمني</label><select class="cmp-select" data-urg="timeline" style="width:100%;margin-top:4px"><option value="">— اختر —</option><option ${f.timeline==='عاجل — أسبوع'? 'selected':''}>عاجل — أسبوع</option><option ${f.timeline==='شهر'? 'selected':''}>خلال شهر</option><option ${f.timeline==='ربع سنة'? 'selected':''}>ربع سنة</option><option ${f.timeline==='مرن'? 'selected':''}>مرن</option></select></div>
    </div>`:''}
    <label style="font-size:11.5px;font-weight:800;color:var(--mut);display:block;margin-top:12px">وصف المشكلة / المشروع</label>
    <textarea id="urgDesc" data-urg-desc rows="3" placeholder="اكتب المشكلة… أو سجّلها صوتياً بالزرار تحت" style="width:100%;margin-top:6px;padding:12px;border:1.5px solid var(--line);border-radius:12px;font-family:inherit;font-size:12.5px;resize:vertical">${f.desc||''}</textarea>
    <button class="btn btn-ghost btn-sm mt8" data-action="urg-voice" id="urgVoiceBtn" style="width:100%">🎤 وصف صوتي → يتحول لنص</button>
    ${urgPhotosHTML()}
    <div class="step-note" style="margin-top:10px">🔔 <span>عند الإرسال يُشعَر <b>${ready} مختصين متاحين</b> — كل واحد يرسل عرضه بناءً على وصف مشكلتك والصور</span></div>
    <button class="btn btn-danger mt14" data-action="urg-send">🚀 إرسال البلاغ — إشعار ${ready} مختصين</button>`:''}
    <button class="btn btn-ghost btn-sm mt8" data-action="urgent-back">→ رجوع للأنواع</button>`));
}
function sheetUrgentSent(){
  const f=state.urgentFlow;
  const people=(f.type==='tech'?TECHNICIANS:CONSULTANTS).slice(0,3);
  const specLabel=(URG_SPECS[f.type]||[]).find(s=>s.id===f.spec)?.label||'';
  openSheet(sheetWrap('✅ تم إرسال البلاغ',
    'أُشعِر المختصون المتاحون — ستصلك عروضهم داخل التطبيق مع إشعار مختصر خلال دقائق',
    `<div class="card pad" style="margin-bottom:12px;background:#ECFDF5;border-color:#A7F3D0">
      <div class="kv"><span class="muted">نوع الطلب</span><b>${URG_TYPES.find(t=>t.id===f.type)?.title||''}</b></div>
      ${f.type!=='parts'?`<div class="kv"><span class="muted">التخصص</span><b>${specLabel} — ${f.sub}</b></div>`:`<div class="kv"><span class="muted">القطعة</span><b>${f.part||'—'}</b></div>`}
      ${f.desc?`<div class="kv" style="align-items:flex-start"><span class="muted">الوصف</span><b style="font-size:11px;text-align:left;max-width:60%">${esc(f.desc)}</b></div>`:''}
      ${(f.photos&&f.photos.length)?`<div class="kv"><span class="muted">صور مرفقة</span><b>📷 ${f.photos.length}</b></div>`:''}
    </div>
    <div class="section-title" style="font-size:13px;margin-top:0">🔔 أُشعِر ${people.length} مختصين:</div>
    ${people.map(p=>`<div class="lead-card" style="padding:10px 13px;margin-bottom:8px">
      <div class="lead-head"><b style="font-size:12px">${p.name}</b><span class="badge b-green">متاح الآن</span></div>
      <div class="lead-meta">${p.spec||p.field} • ⭐ ${p.rating} • ${p.jobs?p.jobs+' عملية':p.sessions+' جلسة'}</div>
    </div>`).join('')}
    <div class="step-note">⏱ <span>كل مختص سيراجع وصف المشكلة ويرسل عرضه — ستصلك العروض على واتساب ويمكنك قبول أي عرض بضغطة.</span></div>
    <button class="btn btn-primary mt14" onclick="closeSheet()">تمام</button>`));
}
/* شريط السلسلة عند المورد: مراجع مرتبطة بدون تفاصيل المشتري الداخلية */
function supplierChainStrip(order){
  const ch=orderChain(order);
  const org=myOrg();
  return `<div class="card pad" style="margin-bottom:10px;background:#F8FAFC">
    <b style="font-size:12px">🔗 سلسلة المستندات</b>
    <div class="kv" style="margin-top:6px"><span class="muted" style="font-size:10.5px">أمر البيع</span><b style="font-size:11px" dir="ltr">${ch.so.id} • ${esc(ch.so.org)}${ch.so.org===org?' <span class="badge b-blue" style="font-size:8.5px">مستندك</span>':''}</b></div>
    <div class="kv"><span class="muted" style="font-size:10.5px">أمر الشراء</span><b style="font-size:11px" dir="ltr">${esc(ch.po)}</b></div>
    ${ch.ships.length?ch.ships.map(sp=>`<div class="kv"><span class="muted" style="font-size:10.5px">الشحنة</span><b style="font-size:11px" dir="ltr">${esc(sp.id)} <span class="badge ${sp.stage>=4?'b-green':sp.stage>=2?'b-blue':'b-amber'}" style="font-size:9px">${sp.stageLabel}</span></b></div>`).join(''):'<div class="kv"><span class="muted" style="font-size:10.5px">الشحنة</span><b style="font-size:10.5px;color:var(--mut)">تُنشأ عند ترسية النقل</b></div>'}
  </div>`;
}
/* ═══ سلسلة مستندات المصنع — أمر الشراء ← أمر البيع ← الشحنة ← أمر العمل ═══ */
function vFactoryChain(){
  const orders=myOrders().filter(o=>!o.serviceOrder);
  return `
  <div class="section-title">🔗 سلسلة المستندات <small>${orders.length} أمر شراء مرتبط</small></div>
  <div class="step-note" style="margin-top:0">كل أمر شراء مربوط بأمر بيع المورد والشحنة وأمر العمل الفني — تفتح التتبع من مستندك وتشوف الحلقة التالية واصل لفين.</div>
  ${orders.map(o=>{
    const ch=orderChain(o);
    const ship=ch.ships[0];
    return `<div class="card pad" style="margin-bottom:9px;cursor:pointer" data-action="order-detail" data-id="${o.id}">
      <div style="display:flex;justify-content:space-between;align-items:center">
        <b style="font-size:12.5px">📦 ${esc(o.id)} — ${esc(o.title)}</b>
        <span class="badge ${o.step>=3?'b-green':'b-blue'}">${esc(o.status)}</span>
      </div>
      <div style="font-size:10.5px;color:var(--mut);margin-top:5px">🔗 أمر البيع <span dir="ltr">${ch.so.id}</span> • ${esc(ch.so.org)}</div>
      ${ship?`<div style="font-size:10.5px;color:#1E40AF;font-weight:700;margin-top:3px">🚚 <span dir="ltr">${esc(ship.id)}</span> — ${ship.stageLabel}${ch.wo?' • 🔧 '+ch.wo.id:''}</div>`
        :`<div style="font-size:10.5px;color:var(--amber);margin-top:3px">🚚 الشحنة تُنشأ عند ترسية النقل${ch.wo?' • 🔧 '+ch.wo.id:''}</div>`}
    </div>`;}).join('')}`;
}
/* ═══ دورة الطرف المقابل من بيئة المورد/الناقل/الفني — نفس المراجع ونفس المحطات ═══ */
const PARTY_CYCLES={supplies:['procure','finance'],install:['install','diag'],shipping:['freight','emergency'],freelance:['diag','install']};
function vPartyLifecycle(){
  const env=supplierEnv().key||'supplies';
  const keys=PARTY_CYCLES[env]||['procure'];
  const list=myOrders();
  const myShips=myShipments();
  return `
  <div class="section-title">🔄 دورات المتابعة <small>${list.length} مستند — ${keys.map(k=>LC[k].title).join(' • ')}</small></div>
  <div class="step-note" style="margin-top:0">دورات المشتري المرتبطة بمستنداتك، من نفس المراجع: أمر الشراء ⇄ أمر البيع ⇄ الشحنة ⇄ أمر العمل. تتابع محطتك والخطوة التالية، والحالة النهائية تُسجَّل على المستند المشترك.</div>
  ${list.length?list.map(o=>{
    const c=lcCurrent(o);
    return `<div class="card pad" style="margin-bottom:12px">
      <div style="display:flex;justify-content:space-between;align-items:center">
        <b style="font-size:12.5px">${o.serviceOrder?'🔧':'📦'} ${esc(o.id)} — ${esc(o.title)}</b>
        <span class="badge b-blue">${esc(o.status)}</span>
      </div>
      <div style="font-size:10.5px;color:var(--mut);margin-top:4px">🔗 ${o.serviceOrder?'أمر عمل':'أمر بيع SO-'+shortRef(o.id)} • المشتري: ${esc(o.buyerOrg||'—')}</div>
      ${keys.map(k=>{const cyc=LC[k],stage=cyc.stages.find(x=>x.id===c[k])||cyc.stages[0];
        const chosen=lcOutcomeOf(o.id,k);const out=cyc.outcomes.find(x=>x.id===chosen);
        return `<div style="margin-top:10px;border-top:1px dashed var(--line);padding-top:8px">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
            <b style="font-size:11.5px">${cyc.icon} ${cyc.title}</b>
            <span class="badge ${out?'b-green':'b-amber'}" style="font-size:9px">${out?out.label:stage.name}</span>
          </div>
          ${lcTrack(k,c[k],true)}
          <div style="font-size:10px;color:var(--mut);margin-top:5px">الطرف المسؤول الآن: <b>${stage.party}</b> • التالي: ${stage.next}</div>
          <button class="btn btn-ghost btn-sm" data-action="lc-open" data-order="${o.id}" data-cycle="${k}" style="width:100%;margin-top:6px;font-size:10.5px;padding:7px">تفاصيل الدورة</button>
        </div>`;}).join('')}
    </div>`;}).join(''):'<div class="empty"><span class="e-ico">🔄</span>لا مستندات مسندة لجهتك بعد</div>'}
  ${env==='shipping'&&myShips.length?`<div class="section-title">🚚 شحنات مسندة</div>${myShips.map(t=>{const o=(DB.orders||[]).find(x=>x.id===t.orderId);
    return `<div class="card pad" style="margin-bottom:9px;cursor:pointer" data-action="ship-open" data-id="${t.id}">
      <div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:12px">🚚 ${esc(t.id)}</b><span class="badge ${t.stage>=4?'b-green':'b-blue'}">${TRIP_STAGES[t.stage]}</span></div>
      <div style="font-size:10.5px;color:var(--mut);margin-top:4px">🔗 ${o?esc(o.id):'—'} • ${esc(t.title)}</div>
    </div>`;}).join('')}`:''}`;
}
/* ═══════════════════════════════════════════════════════════════════════════
   محرّك دورات الحياة — 6 دورات للمشتري، كل دورة محطاتها وحالاتها البديلة
   (نجاح / توقف / رفض / إلغاء / إرجاع) وكل محطة مرتبطة بدورة الطرف الآخر.
   ═══════════════════════════════════════════════════════════════════════════ */
const LC={
  procure:{title:'دورة الشراء والتوريد',icon:'🛒',owner:'المورد (توريدات)',
    stages:[
      {id:'request',name:'الطلب والمواصفات',party:'المشتري',next:'العرض السعري من الموردين'},
      {id:'quotes',name:'تجميع العروض ومقارنتها',party:'المشتري + المورد',next:'الترسية على عرض واحد'},
      {id:'award',name:'الترسية وإصدار أمر الشراء',party:'المشتري',next:'أمر بيع صادر للمورد'},
      {id:'supply',name:'تنفيذ أمر البيع عند المورد',party:'المورد',next:'تجهيز وتأكيد الجاهزية'},
      {id:'freight',name:'ترسية الشحن',party:'اللوجستكس',next:'شحنة مُسندة لناقل'},
      {id:'ship',name:'الشحن والتسليم',party:'اللوجستكس',next:'استلام بكود المستلم'},
      {id:'receipt',name:'الاستلام والفحص',party:'المشتري (البوابة)',next:'قبول أو إرجاع'},
      {id:'settle',name:'المطابقة والدفع',party:'المشتري + المورد',next:'إقفال دورة الشراء'}],
    outcomes:[
      {id:'ok',label:'تم التوريد والاستلام',effect:'إقفال أمر الشراء وإدراج المورد في 평가 الأداء'},
      {id:'noquote',label:'لا عروض كافية',effect:'إعادة نشر الطلب أو تعديل المواصفات'},
      {id:'reject',label:'رفض عند الفحص',effect:'إشعار إرجاع للمورد + شحنة عكسية + خصم من المستحقات'},
      {id:'late',label:'تأخر توريد',effect:'غرامة تأخير حسب شروط الأمر + إشعار أداء'},
      {id:'cancel',label:'إلغاء قبل التجهيز',effect:'إلغاء أمر البيع وإلغاء الشحنة إن لم تتحرك'}]},

  freight:{title:'دورة الشحن واللوجستكس',icon:'🚚',owner:'اللوجستكس (الناقل)',
    stages:[
      {id:'offer',name:'طلب عرض نقل',party:'اللوجستكس',next:'عروض من الناقلين'},
      {id:'award',name:'ترسية النقل',party:'المشتري',next:'شحنة + مندوب مسؤول'},
      {id:'load',name:'التحميل بإثبات',party:'اللوجستكس',next:'مغادرة نقطة التحميل'},
      {id:'transit',name:'في الطريق',party:'اللوجستكس',next:'الوصول للبوابة'},
      {id:'gate',name:'وصول البوابة',party:'اللوجستكس',next:'إدخال كود الاستلام'},
      {id:'proof',name:'إثبات التسليم',party:'المشتري (المستلم)',next:'صرف الأجرة'},
      {id:'payout',name:'مطابقة الأجرة',party:'المشتري',next:'إقفال الشحنة'}],
    outcomes:[
      {id:'ok',label:'تسليم مُثبت بالكود',effect:'أجرة النقل مستحقة بعد المطابقة'},
      {id:'damage',label:'تلف أثناء النقل',effect:'محضر تلف + مطالبة تأمين + إشعار للمورد'},
      {id:'return',label:'إرجاع للبائع',effect:'شحنة عكسية على نفس الناقل بخصم'},
      {id:'nocarrier',label:'لا ناقل قبل الموعد',effect:'تصعيد لترشيح ناقل بديل'},
      {id:'abort',label:'تعذر التحميل',effect:'إلغاء الشحنة وإعادة طرح طلب النقل'}]},

  install:{title:'دورة التركيب والتشغيل',icon:'🔧',owner:'التركيبات',
    stages:[
      {id:'assign',name:'إسناد أمر العمل للفني',party:'المشتري + التركيبات',next:'تعيين فني معتمد'},
      {id:'ready',name:'إشعار جاهزية الموقع',party:'اللوجستكس ← الفني',next:'تحرك الفني'},
      {id:'move',name:'تحرك الفني',party:'التركيبات',next:'استلام الموقع'},
      {id:'onsite',name:'تصريح عمل وعزل طاقة',party:'التركيبات + المصنع',next:'بدء التنفيذ'},
      {id:'work',name:'التنفيذ',party:'التركيبات',next:'اختبار وقبول'},
      {id:'test',name:'اختبار وقبول المصنع',party:'المشتري',next:'إقفال أمر العمل'}],
    outcomes:[
      {id:'ok',label:'تشغيل ناجح مُعتمد',effect:'إغلاق أمر العمل + مستحق التركيب'},
      {id:'rework',label:'إعادة تنفيذ',effect:'إعادة الأمر للتنفيذ بنفس الفني'},
      {id:'nopermit',label:'رفض التصريح',effect:'تأجيل الزيارة حتى استيفاء العزل والسلامة'},
      {id:'damage',label:'تلف قطعة أثناء التركيب',effect:'مطالبة على مسؤولية التركيب + قطعة بديلة'},
      {id:'abort',label:'تعذر الوصول للموقع',effect:'إلغاء الزيارة وإعادة جدولتها'}]},

  diag:{title:'دورة الأعطال والصيانة',icon:'🩺',owner:'الفني الحر',
    stages:[
      {id:'report',name:'بلاغ العطل',party:'المشتري',next:'تشخيص أولي'},
      {id:'triage',name:'تصنيف العطل والأولوية',party:'المشتري + الفني',next:'زيارة تشخيص'},
      {id:'visit',name:'زيارة التشخيص',party:'الفني الحر',next:'تقرير السبب'},
      {id:'quote',name:'عرض قطع الغيار والإصلاح',party:'المورد + الفني',next:'اعتماد المشتري'},
      {id:'fix',name:'الإصلاح',party:'الفني الحر',next:'اختبار التشغيل'},
      {id:'verify',name:'اختبار التشغيل',party:'المشتري',next:'إقفال البلاغ'}],
    outcomes:[
      {id:'ok',label:'إصلاح ناجح',effect:'إقفال البلاغ + تقييم الفني'},
      {id:'nofault',label:'عطل غير مؤكد',effect:'لا مستحقات — تقرير فني بلا مطالبة'},
      {id:'noparts',label:'قطعة غير متوفرة',effect:'حجز البلاغ حتى توفر القطعة مع إشعار'},
      {id:'replace',label:'يُستبدل الأصل',effect:'تحويل الدورة إلى دورة شراء جديدة'},
      {id:'escalate',label:'تصعيد لمقاول',effect:'تحويل البلاغ إلى دورة تركيبات'}]},

  emergency:{title:'دورة الطوارئ',icon:'🚨',owner:'كل الأطراف',
    stages:[
      {id:'alarm',name:'بلاغ طوارئ',party:'المشتري',next:'إشعار فوري للأطراف'},
      {id:'mobilize',name:'تعبئة سريعة',party:'المورد + الفني',next:'عرض فوري خلال دقائق'},
      {id:'dispatch',name:'إرسال الشحنة العاجلة',party:'اللوجستكس',next:'توصيل نفس اليوم'},
      {id:'repair',name:'إصلاح على الطوارئ',party:'التركيبات',next:'تشغيل الخط'},
      {id:'close',name:'تشغيل الخط وإقفال الطوارئ',party:'المشتري',next:'تسوية الطوارئ'}],
    outcomes:[
      {id:'ok',label:'خط يعمل مجدداً',effect:'تسوية كاملة بأسعار الطوارئ'},
      {id:'partial',label:'تشغيل مؤقت',effect:'إقفال مؤقت مع متابعة خلال 24 ساعة'},
      {id:'fail',label:'استمرار التوقف',effect:'تصعيد تنفيذي + غرامة مستوى الخدمة'},
      {id:'wrong',label:'قطعة غير مطابقة',effect:'استبدال فوري على حساب المورّد'}]},

  finance:{title:'دورة المطابقة والسداد',icon:'💳',owner:'المشتري + المورد',
    stages:[
      {id:'invoice',name:'الفاتورة الضريبية',party:'المورد',next:'تطابق أمر الشراء'},
      {id:'match',name:'مطابقة المستندات',party:'المشتري',next:'اعتماد الدفع'},
      {id:'approve',name:'اعتماد الدفع',party:'المشتري',next:'صرف'},
      {id:'pay',name:'الصرف',party:'المشتري',next:'تأكيد الاستلام المالي'},
      {id:'close',name:'إقفال الملف',party:'المشتري + المورد',next:'تقييم الطرف'}],
    outcomes:[
      {id:'ok',label:'سداد كامل',effect:'إقفال مالي + تقييم الأداء'},
      {id:'partial',label:'سداد جزئي',effect:'ترحيل الباقي مع احتجاز ضمان'},
      {id:'dispute',label:'نزاع على الفاتورة',effect:'إيقاف الصرف حتى التسوية'},
      {id:'hold',label:'احتجاز لأداء',effect:'خصم/احتجاز حسب بند الأداء'},
      {id:'deduct',label:'خصم إرجاع/غرامة',effect:'صافي الصرف بعد الخصم'}]},
};
const LC_BY_ORDER={procure:'المورد (توريدات)',freight:'اللوجستكس',install:'التركيبات',diag:'الفني الحر'};
/* دورة الخروج المختارة لكل مستند — بديل نهائي محفوظ */
function setLcOutcome(orderId,cycle,outcomeId){
  DB.lcOut=DB.lcOut||{};
  DB.lcOut[orderId]=DB.lcOut[orderId]||{};
  DB.lcOut[orderId][cycle]=outcomeId;
  saveDB();
}
function lcOutcomeOf(orderId,cycle){
  return DB.lcOut&&DB.lcOut[orderId]?DB.lcOut[orderId][cycle]:null;
}
/* المحطة الحالية لكل دورة في هذا المستند — مشتقة من بيانات المستند الحقيقية */
function lcCurrent(order){
  const ch=orderChain(order);
  const ship=ch.ships[0];
  const tech=order.tech;
  return {
    procure:order.step>=3?'settle':order.step>=2?'receipt':order.step>=1?'supply':(DB.quotes.some(q=>q.rfqId==='sl-'+order.id)?'quotes':'request'),
    freight:ship?(ship.stage>=4?'payout':ship.stage>=3?'proof':ship.stage===2?'gate':ship.stage===1?'transit':'load'):(order.shipping?'award':'offer'),
    install:!tech?'assign':tech.accepted?'test':tech.stage>=5?'test':tech.stage>=4?'work':tech.stage===3?'onsite':tech.stage===2?'move':tech.stage===1?'ready':'assign',
    diag:!tech?'report':(order.tech.visitType==='diagnosis'?(tech.accepted?'verify':tech.stage>=5?'fix':tech.stage>=1?'visit':'triage'):'report'),
    emergency:order.urgent?(order.otp&&order.otp.used?'close':order.tech&&order.tech.stage>=4?'repair':order.step>=2?'dispatch':'mobilize'):'alarm',
    finance:(order.invoice&&order.invoice.total)?(order.otp&&order.otp.used?'pay':'match'):'invoice'
  };
}
/* خط دورة واحدة بأفيال عرض وحالات نهائية */
function lcTrack(cycleKey,cKey,compact){
  const cyc=LC[cycleKey];
  const idx=cyc.stages.findIndex(x=>x.id===cKey);
  const out=lcOutcomeOf(null);
  return `<div class="track" style="margin-top:8px">${cyc.stages.map((st,i)=>{
    const done=i<idx,now=i===idx;
    return `<div class="tstep ${done?'done':now?'now':''}"><i></i><span>${compact?st.name.split(' و')[0]:st.name}</span></div>`;
  }).join('')}</div>`;
}
function vLifecycle(){
  const orders=myOrders().filter(o=>!o.serviceOrder);
  const svc=myOrders().filter(o=>o.serviceOrder);
  const all=[...orders,...svc];
  return `
  <div class="section-title">🔄 دورات حياة المشتري <small>${all.length} مستند نشط — كل دورة حتى نهايتها</small></div>
  <div class="step-note" style="margin-top:0">كل دورة تبدأ من مستندك وتنتهي بحالة نهائية محفوظة: استلام، رفض، تأخير، إرجاع، إلغاء. ومحطاتها مرتبطة بدورات المورد واللوجستكس والتركيبات والفني الحر.</div>
  ${all.length?all.map(o=>{
    const c=lcCurrent(o);
    const cycles=o.serviceOrder?['install','diag','finance']:(o.urgent?['emergency','procure','freight','finance']:['procure','freight','install','finance']);
    return `<div class="card pad" style="margin-bottom:12px">
      <div style="display:flex;justify-content:space-between;align-items:center">
        <b style="font-size:13px">${o.serviceOrder?'🔧':'📦'} ${esc(o.id)} — ${esc(o.title)}</b>
        <span class="badge ${o.step>=3?'b-green':'b-blue'}">${esc(o.status)}</span>
      </div>
      <div style="font-size:10.5px;color:var(--mut);margin-top:4px">🔗 ${o.serviceOrder?'أمر عمل':'أمر شراء SO-'+shortRef(o.id)} • ${fmt(o.total)}</div>
      ${cycles.map(k=>{
        const cyc=LC[k],cur=c[k],stage=cyc.stages.find(x=>x.id===cur)||cyc.stages[0];
        return `<div style="margin-top:10px;border-top:1px dashed var(--line);padding-top:8px">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
            <b style="font-size:11.5px">${cyc.icon} ${cyc.title}</b>
            <span class="badge b-amber" style="font-size:9px">${stage.name}</span>
          </div>
          ${lcTrack(k,cur,true)}
          <div style="font-size:10px;color:var(--mut);margin-top:5px">الطرف المسؤول الآن: <b>${stage.party}</b> • التالي: ${stage.next}</div>
          <button class="btn btn-ghost btn-sm" data-action="lc-open" data-order="${o.id}" data-cycle="${k}" style="width:100%;margin-top:6px;font-size:10.5px;padding:7px">عرض الدورة وحالاتها</button>
        </div>`;}).join('')}
    </div>`;}).join(''):'<div class="empty"><span class="e-ico">🔄</span>لا مستندات نشطة — تبدأ الدورات بأول طلب</div>'}`;
}
/* شاشة دورة واحدة: المحطات، الطرف المسؤول، والحالات النهائية وما يترتب عليها */
function sheetLifecycle(orderId,cycleKey){
  const o=(DB.orders||[]).find(x=>x.id===orderId);
  if(!o||!LC[cycleKey]){toast('الدورة غير متاحة','warn');return;}
  const related=state.role==='factory'?o.buyerOrg===myOrg():myOrders().some(x=>x.id===o.id);
  if(!related){toast('🔒 هذا المستند يخص جهة أخرى','warn');return;}
  const cyc=LC[cycleKey],cur=lcCurrent(o)[cycleKey];
  const idx=cyc.stages.findIndex(x=>x.id===cur);
  const chosen=lcOutcomeOf(orderId,cycleKey);
  const out=cyc.outcomes.find(x=>x.id===chosen);
  openSheet(sheetWrap(cyc.icon+' '+cyc.title,o.id+' • '+o.title,
    `<div class="card pad" style="margin-bottom:10px">
      <div class="kv"><span class="muted">المستند</span><b style="font-size:11px" dir="ltr">${esc(o.id)}</b></div>
      <div class="kv"><span class="muted">الطرف المسؤول عن الدورة</span><b style="font-size:11px">${cyc.owner}</b></div>
      <div class="kv"><span class="muted">المحطة الحالية</span><b style="font-size:11px;color:var(--blue)">${(cyc.stages[idx]||cyc.stages[0]).name}</b></div>
      <div class="kv"><span class="muted">الحالة النهائية</span><b style="font-size:11px;color:${out?'var(--green)':'var(--mut)'}">${out?out.label:'لم تُحسم بعد'}</b></div>
    </div>
    <div class="card pad" style="margin-bottom:10px">
      <b style="font-size:12px">📍 محطات الدورة</b>
      ${cyc.stages.map((st,i)=>`
        <div style="display:flex;gap:8px;align-items:flex-start;padding:7px 0;border-top:${i?'1px dashed var(--line)':'none'}">
          <span style="width:20px;height:20px;border-radius:50%;flex-shrink:0;display:grid;place-items:center;font-size:10px;font-weight:800;
            background:${i<idx?'var(--green)':i===idx?'var(--blue)':'#E2E8F0'};color:${i<=idx?'#fff':'#64748B'}">${i<idx?'✓':i+1}</span>
          <div style="flex:1">
            <b style="font-size:11.5px">${st.name}</b>
            <div style="font-size:10px;color:var(--mut);margin-top:2px">الطرف: ${st.party}${i===idx?' • <b style="color:var(--blue)">جارٍ الآن</b>':''}</div>
          </div>
        </div>`).join('')}
    </div>
    <div class="card pad" style="margin-bottom:10px">
      <b style="font-size:12px">⚖️ الحالات النهائية الممكنة</b>
      <div style="font-size:10px;color:var(--mut);margin:4px 0 6px">اختيار الحالة يُسجَّل على المستند ويظهر لكل الأطراف المعنية بنفس المرجع.</div>
      ${cyc.outcomes.map(x=>`
        <div style="border:1.5px solid ${chosen===x.id?'var(--green)':'var(--line)'};border-radius:10px;padding:9px;margin-top:7px">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
            <b style="font-size:11.5px">${x.label}</b>
            ${chosen===x.id?'<span class="badge b-green" style="font-size:9px">مُسجَّلة</span>':''}
          </div>
          <div style="font-size:10px;color:var(--mut);margin-top:3px">↳ ${x.effect}</div>
          ${chosen!==x.id?`<button class="btn btn-ghost btn-sm" data-action="lc-set" data-order="${o.id}" data-cycle="${cycleKey}" data-out="${x.id}" style="width:100%;margin-top:6px;font-size:10.5px;padding:6px">تسجيل هذه الحالة</button>`:''}
        </div>`).join('')}
    </div>
    <div class="card pad" style="margin-bottom:10px;background:#F8FAFC">
      <b style="font-size:12px">🔗 أطراف هذه الدورة</b>
      ${(()=>{const ch=orderChain(o);const rows=[['أمر الشراء',o.id,'المشتري'],['أمر البيع',ch.so.id,ch.so.org],...(ch.ships.length?ch.ships.map(x=>['الشحنة',x.id,x.org]):[['الشحنة','تُنشأ عند الترسية','اللوجستكس']])];
        return rows.map(r=>`<div class="kv"><span class="muted" style="font-size:10.5px">${r[0]}</span><b style="font-size:11px" dir="ltr">${esc(r[1])} • ${esc(r[2])}</b></div>`).join('');})()}
    </div>
    ${state.role==='factory'?`<button class="btn btn-primary" data-action="order-detail" data-id="${o.id}">📦 فتح المستند الكامل</button>`:''}
    <button class="btn btn-ghost mt8" onclick="closeSheet()">إغلاق</button>`));
}
/* ═══════════ سلسلة المستندات: أمر شراء ⇄ أمر بيع ⇄ شحنة ⇄ أمر عمل ═══════════
   كل مستند يعرف أطرافه، وكل طرف يرى السلسلة كاملة بالمراجع لكن بصلاحية عرض
   على مستنده فقط: يُفتح ما يخصه، ويظهر مرجع الباقي بدون تفاصيل داخلية. */
/* مرجع مختصر ثابت: رقم أمر الشراء نفسه بدون البادئة — SO-2481 تقابل PO-2481 */
function shortRef(m){return m?String(m).replace(/^PO-/,''):'—';}
function orderChain(order){
  const supplier=order.sellerOrg||order.assignedTo||'';
  const soId='SO-'+shortRef(order.id);
  const trs=orderShipTrips(order);
  const so={id:soId,org:supplier,order:order.id,status:order.status,amount:order.total};
  const ships=trs.map(t=>({id:t.id,org:t.supplier,stage:t.stage,stageLabel:TRIP_STAGES[t.stage],order:order.id,so:soId}));
  const wo=order.tech?{id:'WO-'+shortRef(order.id),org:order.tech.company||supplier,stageLabel:TECH_STAGES[order.tech.stage||0],order:order.id,so:soId}:null;
  return {po:order.id,so,ships,wo};
}
function myShipments(){ /* الشحنة تظهر لمن يملكها فعلاً: المصنع المشتري أو شركة النقل المُرسّاة */
  const org=myOrg();
  return (DB.trips||[]).filter(t=>{
    if(t.supplier===org)return true;
    if(state.role!=='factory')return false;
    const o=(DB.orders||[]).find(x=>x.id===t.orderId)||(DB.orders||[]).find(x=>x.groupId&&x.groupId===t.groupId);
    return o?o.buyerOrg===org:(t.buyerOrg||'')===org;
  });
}
function mySaleOrders(){ /* أمر البيع في بيئة المورد — المكافئ لأمر الشراء عند المصنع */
  const org=myOrg();
  return myOrders().map(o=>({
    soId:'SO-'+shortRef(o.id),poId:o.id,title:o.title,status:o.status,buyer:o.buyerOrg,org:o.sellerOrg||o.assignedTo,
    total:o.total,date:o.date,step:o.step,steps:o.steps,order:o,
    shipping:o.shipping||null,ship:(DB.trips||[]).find(t=>t.orderId===o.id||(!!o.groupId&&t.groupId===o.groupId))||null
  }));
}
/* بطاقة السلسلة — تُعرض في كل مستند: المراجع المترابطة وحالة كل حلقة */
function chainBlock(order){
  const ch=orderChain(order);
  const org=myOrg();
  const row=(code,label,org2,status,acts,own)=>{
    const mine=own||org2===org;
    return `<div class="kv" style="align-items:center">
      <span class="muted" style="font-size:10.5px">${label}</span>
      <b style="font-size:11px;display:flex;gap:5px;align-items:center;flex-wrap:wrap">
        <span dir="ltr" style="font-family:monospace;font-size:11px">${code}</span>
        <span class="badge ${status.cls||'b-gray'}" style="font-size:9px">${status.label}</span>
        ${mine?`<span class="badge b-blue" style="font-size:8.5px">مستندك</span>`:''}
      </b>
    </div>`+(acts||'');
  };
  return `<div class="card pad" style="margin-bottom:10px;background:#F8FAFC">
    <b style="font-size:12px">🔗 سلسلة المستندات</b>
    <div style="font-size:10px;color:var(--mut);margin:4px 0 6px">أمر شراء ← أمر بيع ← شحنة ← أمر عمل — كل حلقة تعرف صاحبتها وحالتها.</div>
    ${row(order.id,'أمر الشراء (المشتري)',order.buyerOrg,{label:order.status,cls:order.step>=3?'b-green':'b-blue'},'',order.buyerOrg===org)}
    ${row(ch.so.id,'أمر البيع (المورد)',ch.so.org,{label:order.status,cls:'b-blue'},'',ch.so.org===org)}
    ${ch.ships.length?ch.ships.map(sp=>row(sp.id,'الشحنة (الناقل)',sp.org,{label:sp.stageLabel,cls:sp.stage>=4?'b-green':sp.stage>=2?'b-blue':'b-amber'},
        sp.org===org?`<button class="btn btn-ghost btn-sm" data-action="trip-open" data-id="${sp.id}" style="width:100%;font-size:10.5px;padding:6px;margin:2px 0 6px">🚚 إدارة الرحلة</button>`:`<button class="btn btn-ghost btn-sm" data-action="open-track" data-order="${order.id}" style="width:100%;font-size:10.5px;padding:6px;margin:2px 0 6px">📍 تابع الشحنة</button>`,sp.org===org)).join(''):`<div class="kv"><span class="muted" style="font-size:10.5px">الشحنة (الناقل)</span><b style="font-size:10.5px;color:var(--amber)">تُنشأ عند الترسية</b></div>`}
    ${ch.wo?`<div class="kv"><span class="muted" style="font-size:10.5px">أمر العمل (الفني)</span><b style="font-size:11px">${ch.wo.id} <span class="badge b-amber" style="font-size:9px">${ch.wo.stageLabel}</span></b></div>`:''}
  </div>`;
}
/* ═══ بطاقة تتبع مباشرة — يفتحها الإشعار على المستند نفسه ويظهر واصل لفين ═══ */
function orderShipTrips(order){
  const linkedGroup=(DB.shipLinks||{})[order.groupId];
  return (DB.trips||[]).filter(t=>{
    if(t.orderId&&t.orderId===order.id)return true;
    if(linkedGroup&&t.groupId===order.groupId)return true;
    if(linkedGroup&&t.orderId&&linkedGroup.includes(t.orderId))return true;
    return false;
  });
}
function trackBlock(order,focus){
  const trs=orderShipTrips(order);
  if(!trs.length||!canSeeTimeline('ship')||order.serviceOrder)return '';
  return trs.map(tr=>{
    const next=tr.stage<4?(tr.stage===3?'بانتظار كود الاستلام من المستلم — الكود يظهر في حساب المستلم فقط':(tripStageOf(tr).ok?tripStageOf(tr).label:'🔒 '+tripStageOf(tr).need)):'✅ مكتملة ومُثبت استلامها';
    const pct=Math.round(((tr.stage+ (tr.stage>=4?1:0))/(TRIP_STAGES.length))*100);
    return `<div class="card pad" ${focus?'data-focus="1"':''} style="margin-bottom:10px;border-color:#BFDBFE;background:#F8FBFF">
      <div style="display:flex;justify-content:space-between;align-items:center">
        <b style="font-size:12.5px">📡 تتبع الشحنة — أين وصلت الآن</b>
        <span class="badge ${tr.stage>=4?'b-green':tr.stage>=2?'b-blue':'b-amber'}">${TRIP_STAGES[tr.stage]}</span>
      </div>
      <div style="height:7px;border-radius:99px;background:#E2E8F0;margin:10px 0 6px;overflow:hidden">
        <div style="height:100%;width:${pct}%;background:linear-gradient(90deg,#0066BB,#22BBFF);border-radius:99px"></div>
      </div>
      <div style="font-size:10.5px;color:var(--mut)">المرحلة ${tr.stage+1} من ${TRIP_STAGES.length} • ${esc(tr.id)}</div>
      <div style="font-size:11.5px;color:#1E40AF;margin-top:7px;font-weight:700">➡️ ${next}</div>
      <div style="font-size:10.5px;color:var(--mut);margin-top:6px;line-height:1.8">📍 ${esc(tr.pickup)}<br>🏁 ${esc(tr.drop)}${tr.courier?`<br>👤 ${esc(tr.courier.name)} • <span dir="ltr">${esc(tr.courier.phone)}</span>`:''}</div>
      <div class="track" style="margin-top:10px">${TRIP_STAGES.map((st,i)=>`<div class="tstep ${i<tr.stage?'done':i===tr.stage?'now':''}"><i></i><span>${st}</span></div>`).join('')}</div>
      ${(tr.timeline||[]).length?`<div style="margin-top:10px;border-top:1px dashed var(--line);padding-top:8px">
        <div style="font-size:10.5px;font-weight:800;color:var(--mut);margin-bottom:4px">🧾 سجل الشحنة</div>
        ${tr.timeline.slice().reverse().map(x=>`<div class="kv" style="font-size:10.5px"><span>${new Date(x.at).toLocaleString('ar-EG')}</span><b style="font-size:10.5px">${TRIP_STAGES[x.stage]}</b></div>`).join('')}
      </div>`:''}
      <div style="display:flex;gap:6px;margin-top:9px">
        ${tr.courier?`<a class="btn btn-primary btn-sm" href="tel:${String(tr.courier.phone).replace(/\s/g,'')}" style="flex:1;text-align:center;text-decoration:none;font-size:11px">📞 مندوب الشحن</a>`:''}
        ${(state.role==='factory'||tr.supplier===myOrg())?`<button class="btn btn-ghost btn-sm" data-action="trip-open" data-id="${tr.id}" style="flex:1;font-size:11px">🧾 سجل الرحلة</button>`:''}
      </div>
    </div>`;}).join('');
}
function sheetOrderDetail(order,trackOpts={}){
  /* 🔒 لا يُفتح مستند لجهة غير معنية — أمر الشراء يخص المشتري، وأمر البيع يخص المورد المسند */
  if(order&&state.role){
    const related=myOrders().some(o=>o.id===order.id)||(order.tech&&myTechOrders().some(o=>o.id===order.id));
    if(!related){toast('🔒 هذا المستند يخص جهة أخرى — لا يظهر لك','warn');return;}
  }
  /* 📍 الوصول من إشعار: نفتح كارت التتبع ونسكرل له مباشرةً */
  const focusTrack=!!trackOpts.focus;
  /* 🚚 عروض الشحن الواردة على هذا الطلب — يقارن ويرسّي من هنا */
  const isBuyer=state.role==='factory';
  const shipQuotes=DB.quotes.filter(q=>q.rfqId==='sl-'+order.id);
  const shipBlock=(isBuyer&&shipQuotes.length)?`
    <div class="card pad" style="margin-bottom:10px">
      <b style="font-size:12.5px">🚚 عروض الشحن الواردة <small>(${shipQuotes.length})</small></b>
      ${shipQuotes.map(q=>`
      <div style="border:1.5px solid ${q.status==='won'?'var(--green)':q.status==='lost'?'#E2E8F0':'var(--line)'};border-radius:10px;padding:9px;margin-top:8px">
        <div class="lead-head"><b style="font-size:12px">${q.supplier}</b><b style="color:var(--blue)">${q.price?egp(q.price)+' ج.م':'—'}</b></div>
        <div class="lead-meta">${q.details?.qVehicle?('🚛 '+q.details.qVehicle+' • '):''}${q.details?.qQty?q.details.qQty+' '+(q.details.qUnit||'')+' • ':''}${q.details?.qTransit||''} • ${q.time}</div>
        ${q.status==='won'?'<div class="badge b-green" style="margin-top:5px">✔ الناقل المُرسّى</div>':
          q.status==='lost'?'<div class="badge b-gray" style="margin-top:5px">لم تُرسَ</div>':
          `<button class="btn btn-primary btn-sm mt8" data-action="award-quote" data-id="${q.id}" style="width:100%">✅ رسّي هذا الناقل</button>`}
      </div>`).join('')}
    </div>`:'';
  const ship=o=>o.shipping?`<div class="card pad" style="margin-bottom:10px;background:#EFF6FF;border-color:#BFDBFE"><b style="font-size:12.5px">🚚 الناقل المُرسّى</b><div class="kv mt6"><span class="muted">الشركة</span><b style="font-size:11.5px">${o.shipping.supplier}</b></div><div class="kv"><span class="muted">سعر الشحن</span><b style="font-size:11.5px;color:var(--blue)">${egp(o.shipping.price)} ج.م</b></div>${o.shipping.vehicle?`<div class="kv"><span class="muted">المركبة</span><b style="font-size:11px">${o.shipping.vehicle}</b></div>`:''}${o.shipping.eta?`<div class="kv"><span class="muted">مدة التوصيل</span><b style="font-size:11px">${o.shipping.eta}</b></div>`:''}<div class="kv"><span class="muted">مسؤول التوصيل</span><b style="font-size:11px">${esc((o.shipping.courier&&o.shipping.courier.name)||'يُعيَّن قبل التحميل')}</b></div>
    ${o.shipping.courier?`<div class="kv"><span class="muted">هاتف تشغيلي</span><b style="font-size:11px" dir="ltr">${esc(o.shipping.courier.phone)}</b></div>
    <div class="kv"><span class="muted">اللوحة</span><b style="font-size:11px">${esc(o.shipping.courier.plate||'—')}</b></div>
    <div style="display:flex;gap:6px;margin-top:8px">
      <a class="btn btn-primary btn-sm" href="tel:${String(o.shipping.courier.phone).replace(/\s/g,'')}" style="flex:1;text-align:center;text-decoration:none">📞 اتصال</a>
      <a class="btn btn-ghost btn-sm" href="https://wa.me/2${String(o.shipping.courier.wa||o.shipping.courier.phone).replace(/\D/g,'')}" target="_blank" rel="noopener" style="flex:1;text-align:center;text-decoration:none">💬 واتساب</a>
    </div>`:''}
    <div class="kv"><span class="muted">الحالة</span><b style="font-size:11px;color:var(--green)">✔ مُرسّى — بانتظار التحرك</b></div></div>`:'';
  const techStep=order.tech&&(order.tech.stage||0)>=1&&!(order.tech.accepted)?`
    <div class="card pad" style="margin-bottom:10px;background:#F8FBFF;border-color:#BFDBFE">
      <div style="display:flex;justify-content:space-between;align-items:center">
        <b style="font-size:12.5px">🔧 زيارة التركيب — أين وصل الفني</b>
        <span class="badge ${(order.tech.stage||0)>=5?'b-green':'b-blue'}">${TECH_STAGES[order.tech.stage||0]}</span>
      </div>
      <div style="font-size:11px;color:var(--mut);margin-top:6px">👤 ${esc(order.tech.name)} • ${esc(order.tech.spec||'')} • ${esc(order.tech.company||'')}</div>
      <div class="track" style="margin-top:10px">${TECH_STAGES.map((st,i)=>`<div class="tstep ${i<(order.tech.stage||0)?'done':i===(order.tech.stage||0)?'now':''}"><i></i><span>${st}</span></div>`).join('')}</div>
      <div style="font-size:11px;color:#1E40AF;font-weight:700;margin-top:8px">➡️ ${techGate(order).ok?techGate(order).label:'🔒 '+techGate(order).need}</div>
      <button class="btn btn-ghost btn-sm mt8" data-action="tech-open" data-id="${order.id}" style="width:100%">🧾 فتح أمر العمل وسجل الزيارة</button>
    </div>`:'';
  const tech=order.tech?`<div class="lead-card" style="cursor:pointer" data-action="tech-open" data-id="${order.id}">
    <div class="lead-head"><b>🔧 أمر عمل الفني</b>
      <span class="badge ${order.tech.accepted?'b-green':order.tech.stage>=2?'b-blue':'b-amber'}">${order.tech.accepted?'مقبول ومغلق':TECH_STAGES[order.tech.stage||0]}</span></div>
    <div class="lead-meta">${esc(order.tech.name)} • ${esc(order.tech.spec||'')} • ${esc(order.tech.company||'')}<br>
      📦 البضاعة في الموقع: ${order.tech.readyAt?'✅ مثبتة':'⏳ لم تُثبت'}<br>
      ${order.tech.visitType==='diagnosis'?'🔎 زيارة تشخيص — تُحدد القطع بعد التقرير':'⏱ لا يتحرك إلا بعد وصول القطع المقبولة + تصريح عمل + عزل طاقة'}</div>
    <div class="track" style="margin-top:10px">${TECH_STAGES.map((st,i)=>`<div class="tstep ${i<(order.tech.stage||0)?'done':i===(order.tech.stage||0)?'now':''}"><i></i><span>${st}</span></div>`).join('')}</div>
    <div style="margin-top:8px;font-size:11px;color:var(--blue);font-weight:800">متابعة أمر العمل ›</div>
  </div>`:'';
  /* 🔐 OTP مرتبط بالشحنة والمستلم — يُستهلك مرة واحدة وبمهلة، ويُخزَّن على «الخادم» (DB) لا على الشاشة */
  const otp=order.otp;
  const otpLeft=otp&&otp.exp&&otp.exp>Date.now();
  const canIssue=can('receipt.confirm');
  const otpBlock=order.step>=2?`
    <div class="card pad" style="background:${otp&&otp.used?'#F1F5F9':'#ECFDF5'};border-color:${otp&&otp.used?'var(--line)':'#A7F3D0'};margin-bottom:10px">
      <b style="font-size:13px">🔐 إثبات التسليم — كود الاستلام</b>
      ${state.role==='factory'
        ? `<div style="font-size:11.5px;color:var(--mut);line-height:1.8;margin-top:6px">${otp&&otp.issued?
             (otp.used?`<b style="color:var(--green)">✅ تم استلام الشحنة وإقفال الإثبات بواسطة ${esc(otp.usedBy||'—')}</b>`
             :otpLeft?`كود صادر للمستلم — صالح حتى ${new Date(otp.exp).toLocaleTimeString('ar-EG')} • المحاولات ${otp.tries||0}/5`
             :'انتهت صلاحية الكود — أعد الإصدار قبل وصول المركبة.')        
             :'لم يُصدر كود بعد. يُصدر الكود عند جاهزية الشحنة، ويسري 10 دقائق ويُستهلك مرة واحدة.'}</div>
           ${!otp||!otp.issued
             ? (canIssue?`<button class="btn btn-success btn-sm mt8" data-action="gen-otp" data-id="${order.id}">إصدار كود الاستلام</button>`
                        :`<div class="step-note" style="margin-top:6px">إصدار الكود متاح لدور أمين المخزن/البوابة فقط.</div>`)
             : ``
           }
           ${otp&&otp.issued&&!otp.used?`<div style="font-size:20px;font-weight:900;letter-spacing:8px;color:var(--green);text-align:center;margin:8px 0">${esc(otp.code)}</div>
             <div class="step-note">أدخل هذا الكود في نموذج الاستلام بعد وصول المركبة وتوقيع محضر الفحص.</div>`:''}
           ${otp&&otp.used?'':`<button class="btn btn-ghost btn-sm mt6" data-action="verify-otp" data-id="${order.id}">📥 تسجيل الاستلام بالكود</button>`}`
        : `<div style="font-size:11.5px;color:var(--mut);line-height:1.8">🔒 كود الاستلام سر يخص المستلم في المصنع ولا يظهر لحسابك.
             ${otp&&otp.used?`<br><b style="color:var(--green)">✅ تم إثبات استلام الشحنة</b>`:otp&&otp.issued?`<br><b style="color:var(--txt)">كود صادر — بانتظار استلام المصنع</b>`:''}
           </div>`}
    </div>`:'';  openSheet(sheetWrap(`📦 ${order.id}`,`${order.status} • ${fmt(order.total)}`,
    `<div class="card pad" style="margin-bottom:10px">
      <div class="order-meta" style="margin:0">${order.meta}</div>
      <div class="divider"></div>
      ${order.lines?`<div style="font-size:10.5px;color:var(--mut);font-weight:700;margin:6px 0 2px">بنود الأمر — كمية × سعر وحدة</div>
        ${order.lines.map(l=>`<div class="kv" style="font-size:11px"><span>${esc(l.productName)}${l.part?' <small class="muted">'+esc(l.part)+'</small>':''}</span><b style="font-size:11px">${l.qty} × ${egp(l.unitPrice)} = ${egp(Math.round(l.qty*l.unitPrice))}${l.vatIncl?' <small class="muted">(شامل)</small>':''}</b></div>`).join('')}`
        :order.items.map(i=>`<div class="kv"><span>${typeof i==='string'?esc(i):esc(i.name)}</span><b style="font-size:11.5px">✓</b></div>`).join('')}
      ${order.invoice?`<div class="divider"></div><b style="font-size:11px">🧾 تفاصيل الفاتورة</b>
      <div class="kv mt6"><span class="muted">الإجمالي قبل الضريبة</span><b style="font-size:11px">${fmt(order.invoice.sub+order.invoice.svc)}</b></div>
      ${order.invoice.vat?`<div class="kv"><span class="muted">ض.ق.م 14% (غير الشامل + خدمات)</span><b style="font-size:11px">${fmt(order.invoice.vat)}</b></div>`:''}
      ${order.invoice.vIncl?`<div class="kv"><span class="muted">مشمول ض.ق.م</span><b style="font-size:11px;color:var(--mut)">${fmt(order.invoice.vIncl)}</b></div>`:''}
      ${order.invoice.whTots.goods?`<div class="kv"><span class="muted">منبع سلعي 1%</span><b style="font-size:11px;color:var(--green)">−${fmt(order.invoice.whTots.goods)}</b></div>`:''}
      ${order.invoice.whTots.install?`<div class="kv"><span class="muted">منبع مقاولات 3%</span><b style="font-size:11px;color:var(--green)">−${fmt(order.invoice.whTots.install)}</b></div>`:''}
      ${order.invoice.whTots.consult?`<div class="kv"><span class="muted">منبع استشارات 5%</span><b style="font-size:11px;color:var(--green)">−${fmt(order.invoice.whTots.consult)}</b></div>`:''}
      <div class="kv"><span class="muted">الشحن</span><b style="font-size:11px">${fmt(order.invoice.ship)}</b></div>
      <div class="kv" style="border-top:1px solid var(--line);margin-top:4px;padding-top:6px"><span><b>الإجمالي المستحق</b></span><b style="color:var(--green);font-size:13px">${fmt(order.invoice.total)} ج.م</b></div>`:''}
    </div>
${(()=>{const sp=orderShipTrips(order)[0];
  return sp?'<div class="step-note" style="margin-top:0;background:#EFF6FF;border-color:#BFDBFE;color:#1E40AF">📡 شحنة هذا الطلب '+(sp.stage>=4?'وصلت وأُثبت استلامها بالكود.':'قيد النقل — نسبة الإنجاز '+Math.round(sp.stage/4*100)+'%.')+' التتبع مباشرةً في بطاقة «أين وصلت شحنتك» أدناه.</div>':'';})()}
${state.role==='factory'?chainBlock(order):supplierChainStrip(order)}
${shipBlock}${ship(order)}${trackBlock(order,focusTrack)}${(order.shipping&&order.shipping.supplier&&!orderShipTrips(order).length&&!order.serviceOrder)?`<div class="card pad" style="margin-bottom:10px;background:#FFFBEB;border-color:#FDE68A">
      <b style="font-size:12px;color:#92400E">🚚 الشحنة مُرسّاة — لم يبدأ الناقل التنفيذ بعد</b>
      <div style="font-size:11px;color:#78350F;margin-top:5px;line-height:1.8">الناقل: ${esc(order.shipping.supplier)} • الرحلة تُفتح في حساب الناقل، والتتبع يظهر هنا فور بدئها.</div>
      ${state.role==='factory'?`<button class="btn btn-primary btn-sm mt8" data-action="ship-nudge" data-id="${order.id}" style="width:100%">🔔 تذكير الناقل ببدء الرحلة</button>`:''}
    </div>`:''}${techStep}${tech}${otpBlock}
    ${state.role==='supplier'&&order.step<order.steps.length-1
      ?(can('order.advance.own')
        ?`<button class="btn btn-primary mt10" data-action="order-advance" data-id="${order.id}">✅ تأكيد التجهيز — إشعار المشتري</button>`
        :`<div class="step-note">🔒 دورك الحالي (${ROLE_LABEL[myRoleKey()]||'—'}) لا يسمح بتحريك حالة الطلب — يلزم دور عمليات/مبيعات مخوّل.</div>`)
      :''}
    <button class="btn btn-ghost mt10" onclick="closeSheet()">إغلاق</button>`));
}
/* ═══ شاشة مقارنة عروض RFQ — سعر/مورد/توريد/ضمان/تقييم + ترسية ═══ */
function sheetCompareQuotes(rid){
  const qs=DB.quotes.filter(q=>q.rfqId===rid);
  const lead=DB.leads.find(l=>l.id===rid);
  const blind=lead&&lead.badge==='blind';
  const letters='ABCDEFGH';
  openSheet(sheetWrap('⚖️ مقارنة العروض',qs[0]?.title||'طلب تسعير',
    `<div class="card pad" style="margin-bottom:10px">
      ${qs.map((q,i)=>`
      <div style="border:1.5px solid ${q.status==='won'?'var(--green)':q.status==='lost'?'#E2E8F0':'var(--line)'};border-radius:12px;padding:10px;margin-bottom:8px;background:${q.status==='won'?'#F0FDF4':'transparent'}">
        <div class="lead-head"><b style="font-size:12.5px">${q.status==='won'?q.supplier:(blind?'مورد موثق '+letters[i]:q.supplier)}${q.competitor?' 🏁':''}</b><b style="color:var(--blue);font-size:14px">${q.price?egp(q.price)+' ج.م':'—'}</b></div>
        <div class="lead-meta">⏱ ${q.eta||'حسب الاتفاق'} • 🛡 ${q.warranty||'ضمان حسب العقد'} • ⭐ ${q.rating||'—'} • 🕐 ${q.time}</div>
        ${q.status==='won'?'<div class="badge b-green" style="margin-top:6px">✔ الفائز — أمر الشراء صدر</div>':
          q.status==='lost'?'<div class="badge b-gray" style="margin-top:6px">لم تُرسَ — تمت الترسية لمورد آخر</div>':
          !q.competitor?`<button class="btn btn-primary btn-sm mt8" data-action="award-quote" data-id="${q.id}" style="width:100%">✅ رسّي هذا العرض</button>`:''}
      </div>`).join('')}
    </div>
    <div class="step-note">🔒 في Blind RFQ تبقى هويات الموردين مخفية («موثق A/B/C») حتى الترسية — بعدها فقط تُكشف هوية الفائز للمشتري.</div>
    <button class="btn btn-ghost" onclick="closeSheet()">إغلاق</button>`));
}
const inpSt='padding:12px;border:1.5px solid var(--line);border-radius:12px;font-size:14px;font-family:inherit;width:100%';
function sheetLeadDetail(l0){
  const l=maskLead(l0);
  const req=l.req||{};
  /* 🔒 كل مورد يرى عرضه فقط. */
  const myCo=myOrg();
  const offers=DB.quotes.filter(q=>q.rfqId===l.id&&(q.supplier===myCo||q.status==='won'));
  const sealed=(l.badge==='blind'&&l0.id!==state.userAwardedLead);
  const kv=(k,v)=>v?`<div class="kv"><span class="muted">${k}</span><b style="font-size:11.5px">${v}</b></div>`:'';
  openSheet(sheetWrap('📋 تفاصيل الطلب',l.need||'طلب',
    `<div class="card pad" style="margin-bottom:12px">
      <div class="kv"><span class="muted">العميل</span><b style="font-size:12px">${sealed?'🏭 هوية مخفية — Blind RFQ':esc(l.name)}</b></div>
      <div class="kv"><span class="muted">القطاع</span><b>${esc(l.sector)}</b></div>
      <div class="kv"><span class="muted">المنطقة</span><b>📍 ${esc(l.region)}</b></div>
      <div class="kv"><span class="muted">نوع الطلب</span><b>${l.need||'—'}</b></div>
      <div class="kv"><span class="muted">الحالة</span><b style="color:${l.status==='quoted'?'var(--green)':'var(--amber)'}">${l.status==='quoted'?'تم إرسال عرض — قيد المراجعة':'جديد — لم يُرسل عرض بعد'}</b></div>
    </div>
    <div class="card pad" style="margin-bottom:12px">
      <b style="font-size:12px">🎯 تفاصيل الطلب</b>
      <div class="kv mt8"><span>الطلب</span><b style="font-size:11px">${l.match}</b></div>
      ${kv('الكمية',req.qty)}${kv('نوع الحمولة',req.cargo)}${kv('📍 الاستلام',req.pickup)}${kv('🏁 التسليم',req.drop)}${kv('موعد التسليم',req.neededBy)}${kv('متطلبات خاصة',req.special)}${kv('حد الميزانية',(!sealed&&req.budget)?egp(req.budget)+' ج.م':null)}${kv('طريقة الدفع',req.payment)}${kv('المعدة/الخط',req.machine)}${kv('تكلفة التوقف/ساعة',(!sealed&&req.downtime)?egp(req.downtime)+' ج.م':null)}${kv('قطع غيار',req.partsAvail)}${kv('الموعد المفضل',req.visitWindow)}${kv('نطاق العمل',req.scope)}${kv('المخرجات',req.deliverables)}${kv('الجدول الزمني',req.timeline)}${kv('التخصص',req.spec)}${kv('التخصص الدقيق',req.sub)}${kv('الوصف',req.desc)}${kv('صور مرفقة',req.photos?'📷 '+req.photos+' صور':null)}
      <div class="kv"><span class="muted">ملاحظة</span><b style="font-size:11px">${l.note}</b></div>
    </div>
    <div class="card pad" style="margin-bottom:12px">
      <b style="font-size:12px">🏁 عرضك على هذا الطلب</b>
      <div class="step-note" style="margin-top:6px">🔒 عروض الموردين الآخرين لا تُعرض لك — يراها المشتري المخول فقط. تُكشف هوية الفائز بعد الترسية.</div>
      ${offers.length?offers.map(q=>`<div class="kv"><span>${esc(q.supplier)}${q.competitor?' 🏁':''}</span><b style="font-size:11px">${q.price?egp(q.price)+' ج.م':'—'} • ${q.time}</b></div>`).join(''):'<div class="empty" style="padding:8px">لا عرض لك بعد — كن أول من يقدّم</div>'}
    </div>
    <button class="btn btn-primary mt14" data-action="send-offer" data-id="${l.id}">قدّم عرضك الآن</button>
    <button class="btn btn-ghost btn-sm mt8" data-action="save-lead" data-id="${l.id}">${state.savedLeads.has(l.id)?'★ محفوظ':'☆ حفظ العميل'}</button>
    <button class="btn btn-ghost btn-sm mt8" onclick="closeSheet()">إغلاق</button>`));
}
function sheetServiceDetail(id){
  const env=supplierEnv();
  const s=env.storeItems?.find(x=>x.id===id);
  if(!s){toast('الخدمة غير موجودة','warn');return;}
  openSheet(sheetWrap(s.icon+' '+s.title,s.tag,
    `<div class="card pad" style="margin-bottom:12px">
      <div class="kv"><span class="muted">السعر</span><b style="color:var(--blue)">${s.price}</b></div>
      <div class="kv"><span class="muted">الوصف</span><b style="font-size:11.5px">${s.sub}</b></div>
    </div>
    <div class="card pad" style="margin-bottom:12px">
      <b style="font-size:12px">ما يشمله العرض</b>
      <div class="kv mt8"><span>✓</span><b style="font-size:11px">فحص ميداني شامل</b></div>
      <div class="kv"><span>✓</span><b style="font-size:11px">تقرير فني مصور</b></div>
      <div class="kv"><span>✓</span><b style="font-size:11px">ضمان على العمل المنفذ</b></div>
    </div>
    <button class="btn btn-primary mt14" onclick="closeSheet();toast('✅ تم إرسال تفاصيل الخدمة للعميل المحتمل')">إرسال للعميل</button>
    <button class="btn btn-ghost mt8" onclick="closeSheet()">إغلاق</button>`));
}
function sheetServiceEdit(id){
  const env=supplierEnv();
  const s=env.storeItems?.find(x=>x.id===id);
  if(!s){toast('الخدمة غير موجودة','warn');return;}
  openSheet(sheetWrap('✏️ تعديل الخدمة',s.title,
    `<div style="display:flex;flex-direction:column;gap:10px">
      <input id="svcPrice" type="text" value="${s.price}" style="${inpSt}">
      <input id="svcSub" type="text" value="${s.sub}" style="${inpSt}">
      <button class="btn btn-primary" onclick="closeSheet();toast('✅ تم حفظ التعديلات — ستظهر للعملاء فوراً')">حفظ التعديلات</button>
    </div>`));
}
function sheetQuoteForm(rfqId){
  const env=supplierEnv();
  const rfq=DB.rfqs.find(r=>r.id===rfqId);
  const lead=DB.leads.find(l=>l.id===rfqId);
  const quoteItem=env.quoteItems?.find(r=>r.id===rfqId);
  const req=rfq||lead||quoteItem||{title:'طلب تسعير عام',from:'عميل محتمل'};
  let need=lead?.need;
  if(!need&&quoteItem)need=env.key==='shipping'?'شحن':env.key==='install'?'تركيبات':env.key==='freelance'?'فردي':'توريدات';
  if(!need)need='توريدات';
  const IN=v=>`<input id="${v}" type="text" style="${inpSt}" placeholder="${v}">`;
  let body='',btn='📤 إرسال العرض — سيصل للمشتري فوراً';
  if(need==='شحن'){
    body=`
    <div class="card pad" style="margin-bottom:12px">
      <div class="kv"><span class="muted">العميل</span><b style="font-size:12px">${lead?lead.name:(req.title||'طلب نقل')}</b></div>
      <div class="kv"><span class="muted">الحمولة</span><b style="font-size:11.5px">${lead?.req?.qty||lead?.match||req.qty||'—'}</b></div>
      <div class="kv"><span class="muted">📍 الاستلام</span><b style="font-size:11.5px">${lead?.req?.pickup||lead?.region||'—'}</b></div>
      <div class="kv"><span class="muted">🏁 التسليم</span><b style="font-size:11.5px">${lead?.req?.drop||(lead?.match?.includes('⇄')?lead.match.split('⇄')[1]:'—')}</b></div>
      <div class="kv"><span class="muted">موعد التسليم</span><b>${lead?.req?.neededBy||'حسب الاتفاق'}</b></div>
      ${lead?.req?.special?`<div class="kv"><span class="muted">⚠️ متطلبات خاصة</span><b style="font-size:11px">${lead.req.special}</b></div>`:''}
      <div class="kv"><span class="muted">الدفع</span><b>${lead?.req?.payment||'حسب الاتفاق'}</b></div>
    </div>
    <div style="display:flex;flex-direction:column;gap:10px">
      <input id="qPrice" type="number" placeholder="سعر الرحلة كاملة (ج.م) — شامل/غير شامل ض.ق.م" style="${inpSt}">
      <select id="qVehicle" style="${inpSt};font-size:13px">
        <option>🏍️ موتوسيكل توصيل — قطع صغيرة عاجلة</option><option>🛺 ثلاث عجلات — طرود خفيفة</option><option>🚗 ملاكي — حتى 500 كجم</option><option>🚙 ربع نقل — حتى 1.5 طن</option><option>🚚 نص نقل — حتى 3 طن</option><option>🚛 شاحنة 3 طن — نقل عادي</option><option>🚛 قلاب 10 طن — مواد خام</option><option>🏗️ شاحنة 18 طن — حمولة ثقيلة</option><option>🚢 حاوية 20 قدم</option><option>🚢 حاوية 40 قدم</option><option>🚛 قلاب + رافعة — تحميل特殊</option>
      </select>
      <div style="display:flex;gap:8px">
        <input id="qQty" type="number" placeholder="الكمية" style="${inpSt};width:35%">
        <select id="qUnit" style="${inpSt};width:65%;font-size:13px">
          <option>كجم</option><option>طن</option><option>قطعة</option><option>كرتون</option><option>درج / منصة</option><option>متر مكعب</option><option>حاوية</option>
        </select>
      </div>
      <select id="qTransit" style="${inpSt};font-size:13px">
        <option>توصيل اليوم التالي — مباشر</option><option>خلال 48 ساعة</option><option>خلال 3–5 أيام</option>
      </select>
      <select id="qCover" style="${inpSt};font-size:13px">
        <option>تأمين بضائع مشمول (+2%)</option><option>بدون تأمين</option>
      </select>
      <input id="qNote" type="text" placeholder="ملاحظات إضافية (اختياري)" style="${inpSt}">
    </div>`;
  }else if(need==='تركيبات'||need==='فردي'){
    const isTech=need==='فردي';
    body=`
    <div class="card pad" style="margin-bottom:12px">
      <div class="kv"><span class="muted">${isTech?'البلاغ':'الخدمة المطلوبة'}</span><b style="font-size:11.5px">${lead?lead.match:(req.title||'طلب خدمة')}</b></div>
      <div class="kv"><span class="muted">الأولوية</span><b>${lead?lead.note:(req.urgent?'🚨 طارئ':(req.meta||'عادية'))}</b></div>
    </div>
    <div style="display:flex;flex-direction:column;gap:10px">
      <input id="qPrice" type="number" placeholder="${isTech?'أجر الزيارة / يوم العمل (ج.م)':'سعر الخدمة شامل العمالة (ج.م)'} — شامل/غير شامل ض.ق.م" style="${inpSt}">
      <select id="qEta" style="${inpSt};font-size:13px">
        ${isTech?'<option>متاح الآن — طوارئ</option><option>خلال 2–4 ساعات</option><option>خلال نفس اليوم</option><option>بموعد مسبق غداً</option>':
        '<option>بدء فوري — خلال 24 ساعة</option><option>خلال 2–3 أيام عمل</option><option>جدولة أسبوعية</option><option>عقد صيانة دوري</option>'}
      </select>
      <input id="qScope" type="text" placeholder="نطاق العمل — قطع غيار مستثناة؟ قطع غيار مشمولة؟" style="${inpSt}">
      <input id="qWarranty" type="text" placeholder="ضمان العمل (مثال: 90 يوم على التركيب)" style="${inpSt}">
    </div>`;
  }else{
    body=`
    <div class="card pad" style="margin-bottom:12px">
      <div class="kv"><span class="muted">الكمية المطلوبة</span><b>${lead?lead.match:(req.qty||'—')}</b></div>
      <div class="kv"><span class="muted">زمن التوريد المقترح</span><b>اختر من القائمة</b></div>
    </div>
    <div style="display:flex;flex-direction:column;gap:10px">
      <input id="qPrice" type="number" placeholder="سعر الوحدة (ج.م) — شامل/غير شامل ض.ق.م" style="${inpSt}">
      <select id="qVat" style="${inpSt};font-size:13px">
        <option>السعر غير شامل ض.ق.م 14%</option><option>السعر شامل ض.ق.م</option>
      </select>
      <select id="qEta" style="${inpSt};font-size:13px">
        <option>تسليم فوري — مخزون جاهز</option><option>خلال 24–48 ساعة</option><option>خلال 3–7 أيام</option><option>توريد بالطلب</option>
      </select>
      <input id="qWarranty" type="text" placeholder="مدة الضمان (مثال: 12 شهر / 365 يوم)" style="${inpSt}">
      <input id="qMin" type="number" placeholder="حد أدنى للكمية (اختياري)" style="${inpSt}">
    </div>`;
  }
  openSheet(sheetWrap(need==='شحن'?'🚚 قدّم عرض الشحن':need==='فردي'?'🧑‍🔧 قدّم عرض الخدمة':'💰 قدّم عرض السعر',`${lead?lead.name:(req.title||'طلب')} — ${lead?lead.sector:(req.from||'عميل محتمل')}`,
    `${body}
    <button class="btn btn-primary mt14" data-action="submit-quote" data-id="${rfqId}">${btn}</button>
    <button class="btn btn-ghost mt8" onclick="closeSheet()">إلغاء</button>`));
}
function sheetChat(title,logKey){
  state.chatLog[logKey]=state.chatLog[logKey]||[
    {from:'them',text:'مرحباً، هل القطعة متوفرة بشهادة أصلية؟'},
    {from:'me',text:'نعم متوفرة — أصلية بكرتون مختوم مع فاتورة ETA.'},
    {from:'them',text:'ممتاز — أرسل لي عرض السعر بالتفاصيل'},
  ];
  const log=state.chatLog[logKey];
  openSheet(sheetWrap('💬 '+title,'محادثة آمنة داخل الصفقة — لا يمكن مشاركة بيانات اتصال',
    `<div id="chatBox" style="max-height:280px;overflow-y:auto;display:flex;flex-direction:column;gap:8px;margin-bottom:12px">
      ${log.map(m=>`<div style="align-self:${m.from==='me'?'flex-end':'flex-start'};background:${m.from==='me'?'#DBEAFE':'#F1F5F9'};border-radius:14px;padding:9px 13px;font-size:12px;max-width:80%;line-height:1.6">${esc(m.text)}</div>`).join('')}
    </div>
    <div style="display:flex;gap:8px">
      <input id="chatInput" placeholder="اكتب رسالتك…" style="flex:1;padding:12px;border:1.5px solid var(--line);border-radius:12px;font-size:13px" onkeydown="if(event.key==='Enter')document.querySelector('[data-action=send-chat]').click()">
      <button class="btn btn-primary" data-action="send-chat" data-key="${logKey}" style="width:auto;padding:12px 18px">إرسال</button>
    </div>
    <div style="font-size:10px;color:var(--mut);margin-top:8px">🔒 المحادثة تُسجّل في سجل التدقيق ولا يمكن حذفها.</div>`));
}
function sheetAddItem(){
  openSheet(sheetWrap('➕ إضافة صنف للمتجر','انشر قطعة غيار أو خامة جديدة برقم القطعة والسعر',
    `<div style="display:flex;flex-direction:column;gap:10px">
      <input id="niName" placeholder="اسم الصنف" style="padding:12px;border:1.5px solid var(--line);border-radius:12px;font-size:13px">
      <input id="niPart" placeholder="رقم القطعة / CAS" style="padding:12px;border:1.5px solid var(--line);border-radius:12px;font-size:13px">
      <input id="niPrice" type="number" placeholder="سعر الوحدة (ج.م)" style="padding:12px;border:1.5px solid var(--line);border-radius:12px;font-size:13px">
      <input id="niQty" type="number" placeholder="الكمية المتاحة" style="padding:12px;border:1.5px solid var(--line);border-radius:12px;font-size:13px">
      <select id="niTrack" style="padding:12px;border:1.5px solid var(--line);border-radius:12px;font-size:13px;font-family:inherit">
        <option value="parts">قطع غيار</option><option value="mro">MRO</option><option value="raw">خامات</option>
      </select>
    </div>
    <button class="btn btn-primary mt14" data-action="submit-item">📤 نشر العرض — يظهر فوراً في الكتالوج</button>
    <button class="btn btn-ghost mt8" onclick="closeSheet()">إلغاء</button>`));
}
function sheetCompatible(){
  /* التوافق يحتاج مراجعة هندسية موثقة — لا شارة تلقائية */
  const p=state.selectedProduct;
  openSheet(sheetWrap('🧩 التوافق مع ماكيناتك','مراجعة هندسية موثقة قبل التركيب',
    `<div class="card pad" style="background:#FFFBEB;border-color:#FDE68A;margin-bottom:12px">
      <b style="font-size:12.5px;color:#92400E">⏳ التوافق يحتاج اعتماد مهندس</b>
      <div style="font-size:11.5px;color:#78350F;line-height:1.8;margin-top:6px">
        مخاطر التركيب الكهربائي والتنفيذي عالية: لا تُمنح شارة التوافق إلا بعد مطابقة رقم الصنف والجهد ونوع المداخل والإصدار وخطة الرجوع والاختبار، بتوقيع مهندس معتمد.
      </div>
    </div>
    ${MACHINE_ASSETS.map(m=>`
      <div class="lead-card">
        <div class="lead-head"><b style="font-size:12.5px">🏭 ${esc(m.name)}</b><span class="badge b-gray">⏳ غير متحقق</span></div>
        <div class="lead-meta">${esc(m.spec)}<br>${esc(m.parts)}</div>
        <div style="font-size:10.5px;color:var(--mut);margin-top:6px">المطلوب للاعتماد: مطابقة ${p?esc(p.part):'رقم الصنف'} • الجهد ونوع I/O • الإصدار/البرنامج • خطة رجوع واختبار تشغيل</div>
        <div class="lead-cta">
          <button class="btn btn-primary btn-sm" style="flex:1" data-action="request-compat" data-name="${esc(m.name)}">📝 طلب مراجعة هندسية موثقة</button>
        </div>
      </div>`).join('')}
    <div class="step-note">👷 المراجعة تُسجَّل باسم المهندس وتاريخها ونطاقها — شارة «معتمد» لا تُمنح من مقارنة اسم أو سعر.</div>`));
}

/* ═══════════ رحلات الفني الميداني — من الترسية حتى القبول الفني ═══════════ */
const TECH_STAGES=['مُسندة','إشعار جاهزية الموقع','في الطريق','في الموقع','التنفيذ','اختبار وقبول'];
function myTechOrders(){
  const org=myOrg();
  if(state.role==='factory')return (DB.orders||[]).filter(o=>o.tech&&o.buyerOrg===org);
  return (DB.orders||[]).filter(o=>o.tech&&(o.tech.company===org||o.sellerOrg===org||o.assignedTo===org));
}
function techGate(o){
  const t=o.tech;
  if(!t)return {ok:false,need:''};
  if(t.stage===0)return {ok:true,label:'تأكيد استلام التكليف'};
  if(t.stage===1)return {ok:!!t.readyAt,label:'بدء التحرك إلى الموقع',need:!t.readyAt?'البضاعة لم تُثبت في بوابة المصنع بعد':''};
  if(t.stage===2)return {ok:true,label:'تسجيل الوصول للموقع (تصريح دخول)'};
  if(t.stage===3)return {ok:!!t.permit,label:'بدء التنفيذ',need:!t.permit?'سجّل تصريح العمل والعزل قبل التنفيذ':''};
  if(t.stage===4)return {ok:!!t.report,label:'تقديم تقرير التنفيذ والاختبار',need:!t.report?'أرفق تقرير التنفيذ ونتيجة الاختبار':''};
  return {ok:false,label:'بانتظار قبول المصنع'};
}
function advanceTech(orderId){
  const o=(DB.orders||[]).find(x=>x.id===orderId&&myTechOrders().includes(x));
  if(!o){toast('أمر العمل غير مسند إلى جهتك','warn');return;}
  const t=o.tech,gate=techGate(o);
  if(t.stage>=5){toast('بانتظار قبول المصنع','warn');return;}
  if(!gate.ok){toast('🔒 '+gate.need,'warn');return;}
  t.stage++;t.timeline=t.timeline||[];t.timeline.push({at:Date.now(),stage:t.stage,by:myOrg()});
  DB.audit=DB.audit||[];DB.audit.push({at:Date.now(),by:myOrg(),role:myRoleKey(),action:'tech.stage',order:o.id,to:TECH_STAGES[t.stage]});
  if(t.stage===2)notify('factory','🔧','الفني في الطريق إلى موقعك',o.id+' — '+t.name+' • '+t.spec,'tech:'+o.id,'',{kind:'order',id:o.id});
  if(t.stage===3)notify('factory','🔧','الفني وصل الموقع',o.id+' — بانتظار تصريح العمل','tech:'+o.id,'',{kind:'order',id:o.id});
  if(t.stage===5)notify('factory','✅','انتهى التنفيذ — تقرير جاهز للقبول',o.id+' — راجع التقرير واعتمد','tech:'+o.id,'',{kind:'order',id:o.id});
  saveDB();closeSheet();sheetTech(o.id);render();
  toast('✅ '+o.id+' — '+TECH_STAGES[t.stage],'ok');
}
function acceptTech(orderId){
  const o=(DB.orders||[]).find(x=>x.id===orderId&&x.tech);
  if(!o)return;
  if(!requirePerm('order.approve','قبول العمل الفني يحتاج دور معتمد'))return;
  o.tech.accepted=true;o.tech.acceptedAt=new Date().toLocaleString('ar-EG');o.tech.acceptedBy=(state.user&&state.user.name)||myOrg();
  o.status='مكتمل — قبول فني';o.step=o.steps.length-1;
  DB.audit=DB.audit||[];DB.audit.push({at:Date.now(),by:myOrg(),role:myRoleKey(),action:'tech.accept',order:o.id});
  notify('supplier:تركيبات','✅','اعتُمد العمل الفني '+o.id,'المصنع قبّل التقرير — المستحق جاهز للمطابقة','tech:'+o.id,o.tech.company||o.sellerOrg,{kind:'order',id:o.id});
  notify('factory','🏁','أُغلق أمر العمل '+o.id,'اعتماد فني + تقرير + استلام','order:'+o.id,'',{kind:'order',id:o.id});
  saveDB();closeSheet();render();
  toast('✅ اعتُمد العمل الفني وأُغلق أمر '+o.id,'ok');
}
function sheetTech(orderId){
  const o=(DB.orders||[]).find(x=>x.id===orderId);if(!o||!o.tech)return;
  const t=o.tech,gate=techGate(o),mine=myTechOrders().includes(o);
  openSheet(sheetWrap('🔧 أمر عمل '+o.id,t.title||('زيارة '+(t.visitType==='diagnosis'?'تشخيص':'تركيب'))+' — '+esc(o.buyerOrg||''),
    `<div class="card pad" style="margin-bottom:10px">
      <div class="kv"><span class="muted">المصنع</span><b style="font-size:11.5px">${esc(o.buyerOrg||'—')}</b></div>
      <div class="kv"><span class="muted">الفني</span><b style="font-size:11.5px">${esc(t.name)} • ${esc(t.spec||'')}</b></div>
      <div class="kv"><span class="muted">نوع الزيارة</span><b style="font-size:11px">${t.visitType==='diagnosis'?'تشخيص عطل':'تركيب قطعة محددة'}</b></div>
      <div class="kv"><span class="muted">الموقع</span><b style="font-size:11px">${esc(o.meta||'موقع المصنع')}</b></div>
      <div class="kv"><span class="muted">البضاعة</span><b style="font-size:11px;color:${t.readyAt?'var(--green)':'var(--amber)'}">${t.readyAt?'✅ مثبتة في بوابة المصنع':'⏳ بانتظار وصولها'}</b></div>
    </div>
    <div class="card pad" style="margin-bottom:10px">
      <b style="font-size:12px">📊 مراحل الزيارة</b>
      <div class="track" style="margin-top:10px">${TECH_STAGES.map((st,i)=>`<div class="tstep ${i<t.stage?'done':i===t.stage?'now':''}"><i></i><span>${st}</span></div>`).join('')}</div>
    </div>
    ${mine&&t.stage<5?`<div class="card pad" style="margin-bottom:10px;background:#EFF6FF;border-color:#BFDBFE">
      <b style="font-size:12px">الخطوة التالية</b>
      <div style="font-size:11.5px;color:#1E40AF;margin-top:5px">${gate.ok?gate.label:'🔒 '+gate.need}</div>
      ${t.stage===3?`<button class="btn btn-ghost btn-sm mt8" data-action="tech-permit" data-id="${o.id}" style="width:100%">📝 تسجيل تصريح العمل والعزل</button>`:''}
      ${t.stage===4?`<button class="btn btn-ghost btn-sm mt8" data-action="tech-report" data-id="${o.id}" style="width:100%">📋 تقرير التنفيذ والاختبار</button>`:''}
      ${gate.ok&&t.stage!==3&&t.stage!==4?`<button class="btn btn-primary btn-sm mt8" data-action="tech-advance" data-id="${o.id}" style="width:100%">تنفيذ: ${gate.label}</button>`:''}
    </div>`:''}
    ${t.stage>=5&&!t.accepted?`<div class="card pad" style="background:#FFFBEB;border-color:#FDE68A;margin-bottom:10px">
      <b style="font-size:12px;color:#92400E">⏳ تقرير مقدَّم — بانتظار قبول المصنع</b>
      ${t.report?`<div style="font-size:11px;color:#78350F;margin-top:4px">${esc(t.report.note||'')} • ${esc(t.report.at||'')}</div>`:''}
      ${state.role==='factory'?`<button class="btn btn-success btn-sm mt8" data-action="tech-accept" data-id="${o.id}" style="width:100%">✅ قبول العمل وإغلاق الأمر</button>`:''}
    </div>`:''}
    ${t.accepted?`<div class="card pad" style="background:#ECFDF5;border-color:#A7F3D0;margin-bottom:10px">
      <b style="font-size:12.5px;color:#047857">✅ العمل مقبول ومغلق</b>
      <div style="font-size:11px;color:#065F46;margin-top:4px">قُبل بواسطة ${esc(t.acceptedBy||'—')} • ${esc(t.acceptedAt||'')}</div>
    </div>`:''}
    <div class="card pad">
      <b style="font-size:12px">🧾 سجل الزيارة</b>
      ${(t.timeline||[]).slice().reverse().map(x=>`<div class="kv" style="font-size:10.5px"><span>${new Date(x.at).toLocaleString('ar-EG')}</span><b style="font-size:10.5px">${TECH_STAGES[x.stage]}</b></div>`).join('')||'<div class="empty" style="padding:8px">لا أحداث بعد</div>'}
    </div>
    <button class="btn btn-ghost mt10" onclick="closeSheet()">إغلاق</button>`));
}
function vTechTrips(){
  const list=myTechOrders();
  return `
  <div class="section-title">🔧 أوامر العمل الميدانية <small>${list.length} أمر — ${list.filter(o=>o.tech.stage>=2&&o.tech.stage<5).length} جارٍ</small></div>
  ${list.length?list.map(o=>{const t=o.tech;return `
    <div class="lead-card" style="cursor:pointer" data-action="tech-open" data-id="${o.id}">
      <div class="lead-head"><b style="font-size:12.5px">${esc(o.id)} — ${t.visitType==='diagnosis'?'زيارة تشخيص':'تركيب قطعة'}</b>
        <span class="badge ${t.accepted?'b-green':t.stage>=2?'b-blue':'b-amber'}">${t.accepted?'مقبول':TECH_STAGES[t.stage]}</span></div>
      <div class="lead-meta">🏭 ${esc(o.buyerOrg||'—')}<br>🔧 ${esc(t.name)} • ${esc(t.spec||'')}<br>📦 البضاعة: ${t.readyAt?'✅ في البوابة':'⏳ لم تُثبت'}</div>
      <div class="track" style="margin-top:10px">${TECH_STAGES.map((st,i)=>`<div class="tstep ${i<t.stage?'done':i===t.stage?'now':''}"><i></i><span>${st}</span></div>`).join('')}</div>
    </div>`;}).join(''):'<div class="empty"><span class="e-ico">🔧</span>لا أوامر عمل مسندة</div>'}`;
}

/* ═══ متابعة الطلب من بيئة المورد: أمر البيع ⇄ أمر الشراء ⇄ الشحنة ⇄ أمر العمل ═══ */
function sheetSaleOrder(soId){
  const so=mySaleOrders().find(x=>x.soId===soId);
  if(!so){toast('🔒 أمر البيع يخص جهة أخرى','warn');return;}
  const o=so.order, ch=orderChain(o);
  const shipInfo=so.ship?{stage:so.ship.stage,label:TRIP_STAGES[so.ship.stage],id:so.ship.id}:null;
  openSheet(sheetWrap('🧾 أمر بيع '+so.soId,so.title,
    `<div class="card pad" style="margin-bottom:10px">
      <div class="kv"><span class="muted">أمر الشراء المرتبط</span><b style="font-size:11.5px" dir="ltr">${esc(so.poId)}</b></div>
      <div class="kv"><span class="muted">المشتري</span><b style="font-size:11px">${esc(so.buyer)}</b></div>
      <div class="kv"><span class="muted">القيمة</span><b style="font-size:11.5px;color:var(--green)">${fmt(so.total)}</b></div>
      <div class="kv"><span class="muted">حالة أمر البيع</span><b style="font-size:11px">${esc(so.status)}</b></div>
      ${shipInfo?`<div class="kv"><span class="muted">الشحنة</span><b style="font-size:11px" dir="ltr">${esc(shipInfo.id)} • ${shipInfo.label}</b></div>`:`<div class="kv"><span class="muted">الشحنة</span><b style="font-size:11px;color:var(--mut)">تُسنَد لشركة نقل عند ترسية الشحن</b></div>`}
    </div>
    <div class="card pad" style="margin-bottom:10px">
      <b style="font-size:12px">📊 مراحل أمر البيع</b>
      <div class="track" style="margin-top:10px">${o.steps.map((st,i)=>`<div class="tstep ${i<o.step?'done':i===o.step?'now':''}"><i></i><span>${st}</span></div>`).join('')}</div>
      ${state.role==='supplier'&&o.step<o.steps.length-1&&can('order.advance.own')?`<button class="btn btn-primary btn-sm mt8" data-action="order-advance" data-id="${o.id}" style="width:100%">✅ تأكيد التجهيز — إشعار المشتري</button>`:''}
    </div>
    <button class="btn btn-primary btn-sm" data-action="sale-order" data-id="${o.id}" style="width:100%;margin-bottom:10px">📦 فتح الطلب وتتبعه (${esc(o.id)})</button>
    ${shipInfo?`<div class="card pad" style="margin-bottom:10px;background:#F8FBFF;border-color:#BFDBFE">
      <div style="display:flex;justify-content:space-between;align-items:center">
        <b style="font-size:12px">📡 الشحنة ${esc(shipInfo.id)}</b>
        <span class="badge ${shipInfo.stage>=4?'b-green':shipInfo.stage>=2?'b-blue':'b-amber'}">${shipInfo.label}</span>
      </div>
      <div class="track" style="margin-top:10px">${TRIP_STAGES.map((st,i)=>`<div class="tstep ${i<shipInfo.stage?'done':i===shipInfo.stage?'now':''}"><i></i><span>${st}</span></div>`).join('')}</div>
      <button class="btn btn-ghost btn-sm mt8" data-action="ship-open" data-id="${shipInfo.id}" style="width:100%">تتبع الشحنة والخطوة التالية</button>
    </div>`:''}
    <button class="btn btn-ghost mt8" onclick="closeSheet()">إغلاق</button>`));
}
function vTracking(){
  const isCarrier=supplierEnv().key==='shipping';
  const list=isCarrier?[]:mySaleOrders();
  const ships=myShipments();
  return `
  <div class="section-title">📡 التتبع <small>${isCarrier?ships.length+' شحنة مسندة':list.length+' أمر بيع'} — ${ships.filter(t=>t.stage<4).length} جارية</small></div>
  <div class="step-note" style="margin-top:0">🔗 كل أمر بيع مربوط بأمر الشراء والشحنة وأمر العمل — تتابع ما يخص جهتك فقط، ومراجع الأطراف الأخرى تظهر كمرجع بدون تفاصيلها.</div>
  ${isCarrier?ships.map(t=>{const o=(DB.orders||[]).find(x=>x.id===t.orderId)||(DB.orders||[]).find(x=>x.groupId&&x.groupId===t.groupId);
    return `<div class="card pad" style="margin-bottom:9px;cursor:pointer" data-action="ship-open" data-id="${t.id}">
      <div style="display:flex;justify-content:space-between;align-items:center">
        <b style="font-size:12.5px">🚚 ${esc(t.id)} — ${esc(t.title)}</b>
        <span class="badge ${t.stage>=4?'b-green':t.stage>=2?'b-blue':'b-amber'}">${TRIP_STAGES[t.stage]}</span>
      </div>
      <div style="font-size:10.5px;color:var(--mut);margin-top:5px">🔗 أمر الشراء <span dir="ltr">${o?esc(o.id):'—'}</span> • أمر البيع <span dir="ltr">SO-${o?shortRef(o.id):'—'}</span><br>📍 ${esc(t.pickup.split('—')[0])} ⇢ 🏁 ${esc(t.drop.split('—')[0])}</div>
      <div class="track" style="margin-top:9px">${TRIP_STAGES.map((st,i)=>`<div class="tstep ${i<t.stage?'done':i===t.stage?'now':''}"><i></i><span>${st}</span></div>`).join('')}</div>
    </div>`;}).join('')||'<div class="empty"><span class="e-ico">📡</span>لا شحنات مسندة لجهتك بعد</div>':''}
  ${list.length?list.map(so=>`
    <div class="card pad" style="margin-bottom:9px;cursor:pointer" data-action="sale-open" data-id="${so.soId}">
      <div style="display:flex;justify-content:space-between;align-items:center">
        <b style="font-size:12.5px">🧾 ${so.soId} — ${esc(so.title)}</b>
        <span class="badge ${so.step>=3?'b-green':so.step===2?'b-blue':'b-amber'}">${esc(so.status)}</span>
      </div>
      <div style="font-size:10.5px;color:var(--mut);margin-top:5px">🔗 أمر الشراء <span dir="ltr">${so.poId}</span> • المشتري: ${esc(so.buyer)} • ${fmt(so.total)}</div>
      <div class="track" style="margin-top:9px">${so.steps.map((st,i)=>`<div class="tstep ${i<so.step?'done':i===so.step?'now':''}"><i></i><span>${st}</span></div>`).join('')}</div>
      ${so.ship?`<div style="margin-top:8px;font-size:10.5px;color:#1E40AF;font-weight:700">🚚 الشحنة <span dir="ltr">${esc(so.ship.id)}</span> — ${TRIP_STAGES[so.ship.stage]}</div>`:''}
    </div>`).join(''):(isCarrier?'':'<div class="empty"><span class="e-ico">📡</span>لا أوامر بيع مسندة لجهتك بعد</div>')}`;
}

/* ═══════════ مندوبو التوصيل — يُعيَّن مندوب فعلي عند الترسية ═══ */
const COURIERS={
  'خدمة توصيل سريعة':[
    {name:'أ/ محمد سند',role:'مندوب توصيل',phone:'0100 123 4567',wa:'01001234567',plate:'ن ر ق 4821',vehicle:'موتوسيكل توصيل — صندوق مغلق',rating:4.9},
    {name:'أ/ كريم عبد الله',role:'مندوب توصيل',phone:'0111 987 6543',wa:'01119876543',plate:'ر ك ب 3390',vehicle:'فان صغير — 1.5 طن',rating:4.7},
  ],
  'فاست لاين للنقل':[{name:'أ/ طارق صابر',role:'قائد شاحنة',phone:'0106 445 2211',wa:'01064452211',plate:'ط س م 7712',vehicle:'شاحنة 10 طن',rating:4.8}],
  'ترانس مينا للشحن':[{name:'أ/ ياسر ناصر',role:'مشرف تشغيل',phone:'0122 331 8890',wa:'01223318890',plate:'م ن ا 5120',vehicle:'مقطورة 18 طن',rating:4.6}],
  'ماستر لوجستكس':[{name:'أ/ عمرو سعد',role:'قائد شاحنة',phone:'0128 774 1120',wa:'01287741120',plate:'م ل ج 9034',vehicle:'شاحنة 7 طن',rating:4.5}],
  'نيل إكسبريس للشحن':[{name:'أ/ هاني رشدي',role:'مندوب توصيل',phone:'0109 223 4417',wa:'01092234417',plate:'ن إ ك 2244',vehicle:'فان — 2 طن',rating:4.6}],
};
function pickCourier(supplier){
  const list=COURIERS[supplier]||[];
  if(!list.length)return null;
  const seed=[...String(supplier)].reduce((a,c)=>a+c.charCodeAt(0),0);
  return list[seed%list.length];
}
/* بطاقة التواصل — تظهر للمصنع وللأطراف المعنية فقط، لا للناقلين المنافسين */
function courierBlock(c,opts={}){
  if(!c)return '';
  const tel=String(c.phone).replace(/\s/g,'');
  return `<div class="card pad" style="background:#EFF6FF;border-color:#BFDBFE;margin-bottom:10px">
    <b style="font-size:12.5px">👤 مسؤول التوصيل</b>
    <div class="kv" style="margin-top:6px"><span class="muted">الاسم</span><b style="font-size:11.5px">${esc(c.name)}</b></div>
    <div class="kv"><span class="muted">الدور</span><b style="font-size:11px">${esc(c.role)}${c.rating?` • ⭐ ${c.rating}`:''}</b></div>
    ${c.vehicle?`<div class="kv"><span class="muted">المركبة</span><b style="font-size:11px">${esc(c.vehicle)}</b></div>`:''}
    ${c.plate?`<div class="kv"><span class="muted">رقم اللوحة</span><b style="font-size:11px">${esc(c.plate)}</b></div>`:''}
    <div class="kv"><span class="muted">هاتف تشغيلي</span><b style="font-size:11.5px" dir="ltr">${esc(c.phone)}</b></div>
    <div style="display:flex;gap:6px;margin-top:9px">
      <a class="btn btn-primary btn-sm" href="tel:${tel}" style="flex:1;text-align:center;text-decoration:none">📞 اتصال</a>
      <a class="btn btn-ghost btn-sm" href="https://wa.me/2${String(c.wa||tel).replace(/\D/g,'')}" target="_blank" rel="noopener" style="flex:1;text-align:center;text-decoration:none">💬 واتساب</a>
    </div>
    <div class="step-note" style="margin-top:8px">🔒 رقم تشغيلي للمهمة الحالية فقط — لا يُستخدم للتسويق، ويُقيَّد بعد إقفال الشحنة.</div>
  </div>`;
}

/* ═══════════ رحلات النقل — دورة كاملة من الإسناد حتى إثبات التسليم ═══════════ */
const TRIP_STAGES=['مُسندة','في التحميل','في الطريق','وصلت البوابة','تم التسليم'];
function openShipLeads(){
  return DB.leads.filter(l=>l.need==='شحن'&&l.status!=='closed'&&!DB.quotes.some(q=>q.rfqId===l.id&&q.supplier===myOrg()));
}
function seedTrips(){
  DB.trips=DB.trips||[];
  if(DB.trips.length)return;
  const co='خدمة توصيل سريعة';
  const q={id:'qt-seed-1',rfqId:'sl-SEED-1',need:'شحن',title:'نقل مواد خام — 6 شاحنات',from:'شركة صفا للتوريدات',price:1500,supplier:co,time:'منذ ساعة',status:'won',details:{qVehicle:'6 شاحنات قلاب',qQty:'6',qUnit:'شاحنة',qTransit:'24–36 ساعة'}};
  if(!DB.quotes.find(x=>x.id===q.id))DB.quotes.unshift(q);
  DB.trips.unshift({id:'TRP-1041',quoteId:q.id,orderId:'',courier:pickCourier(co),title:q.title,supplier:co,price:1500,
    pickup:'العاشر من رمضان — المنطقة الصناعية 3 — مخزن العميل',drop:'ميناء السخنة — رصيف الشحن 4 — بوابة المصنع',
    cargo:'مواد خام معبأة على منصات',qty:'6 شاحنات',stage:0,createdAt:Date.now(),
    timeline:[{at:Date.now(),stage:0,by:co}],proofs:{}});
  saveDB();
}

/* رحلة جارية على أمر شراء قائم — يتابعها المصنع لحظياً */
function seedLinkedTrip(){
  DB.trips=DB.trips||[];
  if(!DB.trips.find(x=>x.id==='TRP-1039')){
    const po=(DB.orders||[]).find(o=>o.id==='PO-2470');
    if(po){
      /* المصنع يرى هوية المندوب؛ لوحة الناقل لا تعرض إلا رحلاته هو */
      if(!po.shipping)po.shipping={supplier:'ترانس مينا للشحن',price:1250,vehicle:'مقطورة 18 طن',eta:'24 ساعة',status:'won',time:'أمس'};
      if(!po.shipping.courier)po.shipping.courier=COURIERS['ترانس مينا للشحن'][0];
      po.step=Math.max(po.step||0,2);
      DB.trips.unshift({id:'TRP-1039',quoteId:'',orderId:'PO-2470',supplier:po.shipping.supplier,
        courier:po.shipping.courier,
        title:po.title,price:po.shipping.price||1250,buyerOrg:po.buyerOrg,
        pickup:'مخزن الشرقية للكيماويات الغذائية — العاشر من رمضان',drop:'بوابة مصنع الدلتا — العاشر من رمضان',
        cargo:'خامات غذائية — E330 + بريمكس',qty:po.items.join(' • '),stage:2,createdAt:Date.now()-5400e3,
        timeline:[{at:Date.now()-5400e3,stage:0,by:po.shipping.supplier},
                  {at:Date.now()-3600e3,stage:1,by:po.shipping.supplier},
                  {at:Date.now()-900e3,stage:2,by:po.shipping.supplier}],
        proofs:{pickup:true}});
      /* إشعارات حقيقية مرتبطة بالرحلة — تُزار مرة واحدة ثم تبقى في الأرشيف */
      if(!DB.shipNotifSeeded){
        notify('factory','🚚','الشحنة وصلت بوابة المصنع','TRP-1039 — بانتظار إدخال كود الاستلام','','',{kind:'trip',id:'TRP-1039'});
        notify('factory','🚚','الشحنة غادرت نقطة التحميل','TRP-1039 — الشرقية للكيماويات ⇢ بوابة مصنع الدلتا','','',{kind:'trip',id:'TRP-1039'});
        DB.shipNotifSeeded=true;
      }
    }
  }
  saveDB();
}
/* أي شحنة مُرسّاة لا بد أن يكون لها رحلة عند الناقل — لا شحنة بلا تنفيذ */
function ensureTripsForAwarded(){
  DB.trips=DB.trips||[];
  (DB.orders||[]).forEach(o=>{
    const sh=o.shipping;
    if(!sh||!sh.supplier||o.serviceOrder)return;
    const exists=DB.trips.some(t=>t.orderId===o.id||(t.groupId&&o.groupId&&t.groupId===o.groupId));
    if(exists)return;
    let seq=1040+DB.trips.length+1,id='TRP-'+seq;
    while(DB.trips.some(t=>t.id===id)){seq++;id='TRP-'+seq;}
    const seller=o.sellerOrg||'مخزن المورد';
    DB.trips.unshift({id,quoteId:'',orderId:o.id,groupId:o.groupId||'',supplier:sh.supplier,
      courier:sh.courier||pickCourier(sh.supplier),
      title:o.title,price:sh.price||0,
      pickup:'مخزن '+seller+' — '+(((DB.leads||[]).find(l=>l.need==='شحن'&&l.id==='sl-'+o.id)||{}).region||'العاشر من رمضان'),
      drop:'بوابة '+(o.buyerOrg||'المصنع')+' — التسليم على المستلم',
      cargo:(o.items||[]).join(' • '),qty:String((o.items||[]).length)+' صنف',stage:0,createdAt:Date.now(),
      timeline:[{at:Date.now(),stage:0,by:sh.supplier}],proofs:{}});
  });
  saveDB();
}
function myTrips(){return (DB.trips||[]).filter(t=>t.supplier===myOrg());}
function tripByQuoteId(id){return (DB.trips||[]).find(t=>t.quoteId===id);}
function tripStageOf(t){/* موانع الانتقال — كل مرحلة تحتاج شرطاً حقيقياً */
  if(t.stage===0)return {ok:true,label:'بدء التحميل من نقطة الاستلام',need:''};
  if(t.stage===1)return {ok:!!t.proofs.pickup,label:'تأكيد مغادرة نقطة التحميل',need:!t.proofs.pickup?'سجّل إثبات التحميل (الكمية والصور)' :''};
  if(t.stage===2)return {ok:true,label:'تأكيد الوصول إلى البوابة',need:''};
  if(t.stage===3)return {ok:true,label:'تسجيل استلام المستلم بالكود',need:''};
  return {ok:false,label:'اكتملت الرحلة',need:''};
}
function advanceTrip(id){
  const t=(DB.trips||[]).find(x=>x.id===id&&x.supplier===myOrg());
  if(!t){toast('الرحلة غير مسندة إلى جهتك','warn');return;}
  if(t.stage>=4){toast('الرحلة مكتملة بالفعل','warn');return;}
  const gate=tripStageOf(t);
  if(!gate.ok){toast('🔒 '+gate.need,'warn');return;}
  if(t.stage===3){toast('التسليم يُثبته المستلم بالكود في حسابه — سلّم الكود للمستلم','warn');return;}
  t.stage++;t.timeline.push({at:Date.now(),stage:t.stage,by:myOrg()});
  DB.audit=DB.audit||[];DB.audit.push({at:Date.now(),by:myOrg(),role:myRoleKey(),action:'trip.stage',order:t.id,to:TRIP_STAGES[t.stage]});
  const buyerOf=()=>{const o=(DB.orders||[]).find(x=>x.id===t.orderId)||{};return o.buyerOrg||(t.buyerOrg||t.drop.replace(/^بوابة\s*/,'').split('—')[0].trim())||'';};
  t.buyerOrg=buyerOf();
  if(t.stage===1)notify('factory','🚚','الشحنة غادرت نقطة التحميل',t.id+' — '+t.pickup.split('—')[0]+' ⇢ '+t.drop.split('—')[0],'','',{kind:'trip',id:t.id});
  if(t.stage===2){
    notify('factory','🚚','الشحنة وصلت بوابة المصنع',t.id+' — بانتظار إدخال كود الاستلام','','',{kind:'trip',id:t.id});
    /* 🔔 الفني المعني فقط: البضاعة وصلت بوابته — يبدأ زيارة التركيب */
    const buyerOrg=(t.orderId&&(DB.orders.find(o=>o.id===t.orderId)||{}).buyerOrg)||t.buyerOrg||myOrg();
    (DB.orders||[]).filter(o=>o.tech&&!o.tech.accepted&&o.buyerOrg===buyerOrg).forEach(so=>{
      so.tech.readyAt=Date.now();
      if((so.tech.stage||0)<1)so.tech.stage=1;
      so.tech.timeline=so.tech.timeline||[];so.tech.timeline.push({at:Date.now(),stage:1,by:'الشحنة '+t.id});
      notify('tech:'+so.id,'🔧','بضاعة جاهزة في الموقع — ابدأ زيارة التركيب',so.id+' — القطع وصلت بوابة المصنع','tech:'+so.id,so.tech.company||'',{kind:'order',id:so.id});
    });
  }
  saveDB();render();closeSheet();sheetTrip(t.id);
  toast('✅ '+t.id+' — '+TRIP_STAGES[t.stage],'ok');
}
/* ═══ شاشة الشحنة عند المصنع المشتري — تتبع كامل وحلقة مرتبطة بأمر الشراء ═══ */
function sheetShipment(t,order){
  const next=t.stage>=4?'✅ مكتملة ومُثبت استلامها بالكود':(tripStageOf(t).ok?tripStageOf(t).label:'بانتظار الخطوة التالية من الناقل: '+(tripStageOf(t).need||''));
  openSheet(sheetWrap('🚚 شحنة '+t.id,order?('أمر الشراء '+order.id+' • '+TRIP_STAGES[t.stage]):TRIP_STAGES[t.stage],
    `<div class="card pad" style="margin-bottom:10px;border-color:#BFDBFE;background:#F8FBFF">
      <div style="display:flex;justify-content:space-between;align-items:center">
        <b style="font-size:12.5px">📡 أين وصلت شحنتك الآن</b>
        <span class="badge ${t.stage>=4?'b-green':t.stage>=2?'b-blue':'b-amber'}">${TRIP_STAGES[t.stage]}</span>
      </div>
      <div class="track" style="margin-top:10px">${TRIP_STAGES.map((st,i)=>`<div class="tstep ${i<t.stage?'done':i===t.stage?'now':''}"><i></i><span>${st}</span></div>`).join('')}</div>
      <div style="font-size:11.5px;color:#1E40AF;margin-top:9px;font-weight:700">➡️ ${next}</div>
    </div>
    <div class="card pad" style="margin-bottom:10px">
      <div class="kv"><span class="muted">الناقل</span><b style="font-size:11.5px">${esc(t.supplier)}</b></div>
      <div class="kv"><span class="muted">📍 التحميل</span><b style="font-size:11px">${esc(t.pickup)}</b></div>
      <div class="kv"><span class="muted">🏁 التسليم</span><b style="font-size:11px">${esc(t.drop)}</b></div>
      <div class="kv"><span class="muted">الحمولة</span><b style="font-size:11px">${esc(t.cargo)} • ${esc(t.qty)}</b></div>
      <div class="kv"><span class="muted">أجرة النقل</span><b style="font-size:11.5px;color:var(--blue)">${egp(t.price)} ج.م</b></div>
      ${order?`<div class="kv"><span class="muted">أمر الشراء</span><b style="font-size:11px" dir="ltr">${esc(order.id)}</b></div>
      <div class="kv"><span class="muted">أمر البيع</span><b style="font-size:11px" dir="ltr">SO-${shortRef(order.id)} • ${esc(order.sellerOrg||'—')}</b></div>`:''}
    </div>
    ${t.courier?courierBlock(t.courier,{order:order?order.id:''}):''}
    <div class="card pad" style="margin-bottom:10px">
      <b style="font-size:12px">🧾 سجل الشحنة</b>
      ${(t.timeline||[]).slice().reverse().map(x=>`<div class="kv" style="font-size:10.5px"><span>${new Date(x.at).toLocaleString('ar-EG')}</span><b style="font-size:10.5px">${TRIP_STAGES[x.stage]}</b></div>`).join('')||'<div class="empty" style="padding:8px">لا أحداث بعد</div>'}
    </div>
    ${order?`<button class="btn btn-ghost mt8" data-action="order-detail" data-id="${order.id}">📦 فتح أمر الشراء ${esc(order.id)}</button>`:''}
    <button class="btn btn-ghost mt8" onclick="closeSheet()">إغلاق</button>`));
}
function sheetTrip(id){
  const t=(DB.trips||[]).find(x=>x.id===id);
  if(!t){toast('الشحنة غير موجودة','warn');return;}
  const mine=t.supplier===myOrg();
  /* المصنع المشتري يرى الشحنة من بيئته: التتبع الكامل بدون أدوات تشغيل الناقل */
  const linkedOrder=(DB.orders||[]).find(x=>x.id===t.orderId)||(DB.orders||[]).find(x=>x.groupId&&x.groupId===t.groupId);
  if(!mine){
    if(state.role==='factory'&&linkedOrder&&linkedOrder.buyerOrg===myOrg()){
      return sheetShipment(t,linkedOrder);
    }
    toast('🔒 هذه الشحنة تخص ناقلاً آخر','warn');return;
  }
  const gate=tripStageOf(t);
  openSheet(sheetWrap('🚚 شحنة '+t.id,t.title,
    `<div class="card pad" style="margin-bottom:10px">
      <div class="kv"><span class="muted">الناقل</span><b style="font-size:11.5px">${esc(t.supplier)}</b></div>
      <div class="kv"><span class="muted">الحمولة</span><b style="font-size:11.5px">${esc(t.cargo)} • ${esc(t.qty)}</b></div>
      <div class="kv"><span class="muted">📍 التحميل</span><b style="font-size:11px">${esc(t.pickup)}</b></div>
      <div class="kv"><span class="muted">🏁 التسليم</span><b style="font-size:11px">${esc(t.drop)}</b></div>
      <div class="kv"><span class="muted">أجرة النقل</span><b style="font-size:11.5px;color:var(--blue)">${egp(t.price)} ج.م — تُصرف بعد إثبات التسليم</b></div>
      <div class="kv"><span class="muted">المندوب المسؤول</span><b style="font-size:11.5px">${esc((t.courier&&t.courier.name)||'—')}${t.courier&&t.courier.plate?' • '+esc(t.courier.plate):''}</b></div>
    </div>
    ${mine&&t.courier?`<div style="display:flex;gap:6px;margin-bottom:10px">
      <button class="btn btn-ghost btn-sm" data-action="trip-reassign" data-id="${t.id}" style="flex:1">🔄 تغيير المندوب</button>
    </div>`:''}
    <div class="card pad" style="margin-bottom:10px">
      <b style="font-size:12px">📊 مراحل الرحلة</b>
      <div class="track" style="margin-top:10px">${TRIP_STAGES.map((st,i)=>`<div class="tstep ${i<t.stage?'done':i===t.stage?'now':''}"><i></i><span>${st}</span></div>`).join('')}</div>
    </div>
    ${mine&&t.stage<4?`<div class="card pad" style="margin-bottom:10px;background:#EFF6FF;border-color:#BFDBFE">
      <b style="font-size:12px">الخطوة التالية</b>
      <div style="font-size:11.5px;color:#1E40AF;margin-top:5px;line-height:1.8">${gate.ok?gate.label:'🔒 '+gate.need}</div>
      ${t.stage===1?`<button class="btn btn-ghost btn-sm mt8" data-action="trip-proof" data-id="${t.id}" style="width:100%">📷 تسجيل إثبات التحميل</button>`:''}
      ${t.stage===3?`<div class="step-note" style="margin-top:6px">اطلب من المستلم إدخال كود الاستلام في حسابه — الكود لا يظهر لك.</div>`
        :gate.ok?`<button class="btn btn-primary btn-sm mt8" data-action="trip-advance" data-id="${t.id}" style="width:100%">تنفيذ: ${gate.label}</button>`:''}
    </div>`:''}
    ${t.stage===4?`<div class="card pad" style="background:#ECFDF5;border-color:#A7F3D0;margin-bottom:10px">
      <b style="font-size:12.5px;color:#047857">✅ تم تسليم الشحنة وإثباتها من المستلم</b>
      <div style="font-size:11px;color:#065F46;margin-top:4px">الأجرة مستحقة الآن — تُصرف بعد مطابقة محضر الاستلام.</div>
    </div>`:''}
    <div class="card pad">
      <b style="font-size:12px">🧾 سجل الرحلة</b>
      ${t.timeline.slice().reverse().map(x=>`<div class="kv" style="font-size:10.5px"><span>${new Date(x.at).toLocaleString('ar-EG')}</span><b style="font-size:10.5px">${TRIP_STAGES[x.stage]}</b></div>`).join('')}
    </div>
    <button class="btn btn-ghost mt10" onclick="closeSheet()">إغلاق</button>`));
}
function quoteDetail(qid){
  const q=DB.quotes.find(x=>x.id===qid);
  if(!q){toast('العرض غير موجود','warn');return;}
  const t=tripByQuoteId(qid);
  /* سلسلة المستندات المرتبطة بعرض النقل */
  const chainCard=(()=>{
    const linked=(DB.shipLinks&&Object.entries(DB.shipLinks).find(([g])=>('sl-'+g.slice(0,14))===q.rfqId))||null;
    const oid=(t&&t.orderId)?t.orderId:(linked?linked[1][0]:'');
    return `<div class="card pad" style="margin-bottom:10px;background:#F8FAFC">
      <b style="font-size:12px">🔗 سلسلة المستندات</b>
      <div class="kv" style="margin-top:6px"><span class="muted" style="font-size:10.5px">أمر الشراء (المشتري)</span><b style="font-size:11px" dir="ltr">${oid?esc(oid):'—'}</b></div>
      <div class="kv"><span class="muted" style="font-size:10.5px">أمر البيع / عرض النقل</span><b style="font-size:11px" dir="ltr">${oid?'SO-'+shortRef(oid):'—'} • ${esc(q.supplier)}</b></div>
      <div class="kv"><span class="muted" style="font-size:10.5px">الشحنة</span><b style="font-size:11px">${t?esc(t.id)+' • '+TRIP_STAGES[t.stage]:'تُنشأ عند بدء التنفيذ'}</b></div>
    </div>`;
  })();
  const won=q.status==='won';
  openSheet(sheetWrap('📤 عرضي المُرَسّى',q.title,
    `<div class="card pad" style="margin-bottom:10px">
      <div class="kv"><span class="muted">الحالة</span><b style="font-size:11.5px;color:${won?'var(--green)':'var(--mut)'}">${won?'🏆 فائز — أمر النقل صادر':q.status==='lost'?'لم تُرسَ':'قيد المراجعة'}</b></div>
      <div class="kv"><span class="muted">السعر</span><b style="font-size:11.5px;color:var(--blue)">${q.price?egp(q.price)+' ج.م':'—'}</b></div>
      ${q.details?.qVehicle?`<div class="kv"><span class="muted">المركبة</span><b style="font-size:11px">${esc(q.details.qVehicle)}</b></div>`:''}
      ${q.details?.qTransit?`<div class="kv"><span class="muted">مدة التوصيل</span><b style="font-size:11px">${esc(q.details.qTransit)}</b></div>`:''}
      <div class="kv"><span class="muted">الطلب</span><b style="font-size:11px">${esc(q.title)}</b></div>
    </div>
    ${chainCard}
    ${won?(t?`<button class="btn btn-primary" data-action="trip-open" data-id="${t.id}" style="width:100%">🚚 متابعة الرحلة ${esc(t.id)}</button>`
      :`<button class="btn btn-primary" data-action="trip-start" data-id="${qid}" style="width:100%">🚚 بدء تنفيذ الرحلة</button>
        <div class="step-note">بعد الفوز تبدأ دورة التنفيذ: تحميل بإثبات ← طريق ← بوابة ← استلام المستلم بالكود.</div>`)
      :`<div class="step-note">يظهر زر بدء الرحلة بعد ترسية العرض عليك.</div>`}
    <button class="btn btn-ghost mt8" onclick="closeSheet()">إغلاق</button>`));
}
function startTrip(qid){
  const q=DB.quotes.find(x=>x.id===qid);
  if(!q||q.status!=='won'){toast('لا يمكن بدء رحلة قبل الترسية','warn');return;}
  if(tripByQuoteId(qid)){const t=tripByQuoteId(qid);closeSheet();sheetTrip(t.id);return;}
  const lead=DB.leads.find(l=>l.id===q.rfqId)||{};
  const req=lead.req||{};
  const linkedOrders=(DB.shipLinks&&Object.entries(DB.shipLinks).find(([g])=>('sl-'+g.slice(0,14))===q.rfqId))||null;
  const courier=pickCourier(myOrg());
  const trip={id:'TRP-'+(1041+(DB.trips||[]).length+1),quoteId:qid,orderId:(linkedOrders&&linkedOrders[1][0])||lead.id||'',groupId:linkedOrders?linkedOrders[0]:'',courier,title:q.title,supplier:myOrg(),price:q.price||0,
    pickup:req.pickup||'نقطة التحميل — مخزن المورد',drop:req.drop||'بوابة المصنع',
    cargo:req.cargo||'بضاعة صناعية',qty:req.qty||q.details?.qQty||'—',stage:0,createdAt:Date.now(),
    timeline:[{at:Date.now(),stage:0,by:myOrg()}],proofs:{}};
  DB.trips=DB.trips||[];DB.trips.unshift(trip);
  DB.audit=DB.audit||[];DB.audit.push({at:Date.now(),by:myOrg(),role:myRoleKey(),action:'trip.create',order:trip.id});
  notify('factory','🚚','بدأ تنفيذ رحلة '+trip.id,trip.pickup.split('—')[0]+' ⇢ '+trip.drop.split('—')[0],'','',{kind:'trip',id:trip.id});
  /* أمر الشراء يعرف رحلته — يظهر التتبع للطرفين */
  (trip.orderId?(DB.orders||[]).filter(o=>o.id===trip.orderId):[]).forEach(o=>{
    o.shipping=o.shipping||{supplier:myOrg(),price:q.price||0,status:'won',time:'الآن',courier};
    o.shipping.courier=o.shipping.courier||courier;
    if(o.step<2)o.step=2;
  });
  saveDB();closeSheet();sheetTrip(trip.id);
  toast('🚚 بدأت الرحلة '+trip.id+' — الخطوة الأولى: التحميل','ok');
}
function vTrips(){
  const list=myTrips();
  return `
  <button class="btn btn-ghost btn-sm" data-action="goto-quotes" style="margin-bottom:10px">→ رجوع للعروض</button>
  <div class="section-title">🚚 رحلاتي <small>${list.length} رحلة — ${list.filter(t=>t.stage<4).length} جارية</small></div>
  ${list.length?list.map(t=>`
    <div class="lead-card" style="cursor:pointer" data-action="trip-open" data-id="${t.id}">
      <div class="lead-head"><b style="font-size:12.5px">${esc(t.id)} — ${esc(t.title)}</b>
        <span class="badge ${t.stage===4?'b-green':t.stage===2?'b-blue':'b-amber'}">${TRIP_STAGES[t.stage]}</span></div>
      <div class="lead-meta">📍 ${esc(t.pickup.split('—')[0])} ⇢ 🏁 ${esc(t.drop.split('—')[0])}<br>📦 ${esc(t.cargo)} • ${esc(t.qty)} • 💰 ${egp(t.price)} ج.م</div>
      <div class="track" style="margin-top:10px">${TRIP_STAGES.map((st,i)=>`<div class="tstep ${i<t.stage?'done':i===t.stage?'now':''}"><i></i><span>${st}</span></div>`).join('')}</div>
    </div>`).join(''):'<div class="empty"><span class="e-ico">🚚</span>لا رحلات مسندة بعد<br><small>افز بعرض نقل من قسم العروض لتبدأ أول رحلة</small></div>'}`;
}

/* ═══════════ تسجيل الاستلام بالكود — يستهلك الكود وينشئ محضر استلام ═══════════ */
function takeDelivery(orderId,typedCode){
  const o=DB.orders.find(x=>x.id===orderId);
  if(!o){toast('الطلب غير موجود','warn');return;}
  if(o.otp&&o.otp.used){toast('🔒 تم تسجيل استلام هذه الشحنة بالفعل','warn');return;}
  const otp=o.otp;
  const input=typedCode||($('#otpInput')?.value||'').trim();
  if(!otp||!otp.issued){toast('لا يوجد كود صادر لهذه الشحنة — أصدر الكود أولاً','warn');return;}
  if(otp.exp<Date.now()){toast('⌛ انتهت صلاحية الكود — أعد الإصدار','warn');return;}
  otp.tries=(otp.tries||0)+1;
  if(otp.tries>5){toast('🔒 تجاوزت عدد المحاولات — أعد إصدار كود جديد','warn');saveDB();return;}
  if(otp.code!==input){
    saveDB();
    toast('كود غير صحيح — المحاولة '+otp.tries+' من 5','warn');
    return;
  }
  otp.used=true;otp.usedAt=new Date().toLocaleString('ar-EG');otp.usedBy=(state.user&&state.user.name)||myOrg();
  o.receipt={at:new Date().toLocaleString('ar-EG'),by:otp.usedBy,qtyNote:'استلام كمي مخزني — بانتظار الفحص الفني'};
  const i=o.steps.findIndex(x=>/استلام/.test(x));
  if(i>-1){o.step=i;o.status=o.steps[i];}
  DB.audit=DB.audit||[];DB.audit.push({at:Date.now(),by:myOrg(),role:myRoleKey(),action:'delivery.confirmed',order:o.id});
  /* 🚚 إغلاق رحلة النقل المرتبطة تلقائياً — الأجرة تصبح مستحقة */
  (DB.trips||[]).forEach(t=>{
    const linkIds=Object.entries(DB.shipLinks||{}).find(([g,ids])=>ids.includes(o.id));
    const linkedToOrder=(t.orderId&&String(o.id).includes(t.orderId))||(o.groupId&&DB.shipLinks&&(DB.shipLinks[o.groupId]||[]).includes(o.id)&&(DB.shipLinks[o.groupId]||[]).some(id=>id===o.id))||(linkIds&&t.groupId===linkIds[0])||(o.rfqId&&t.quoteId===o.rfqId);
    const sameSupplierTrip=t.supplier===myOrg();
    const linked=linkedToOrder&&!sameSupplierTrip;
    if(linked&&t.stage<4){t.stage=4;t.timeline.push({at:Date.now(),stage:4,by:otp.usedBy});t.proofs.delivery={at:otp.usedAt,by:otp.usedBy,confirmed:true};
      notify('supplier:'+t.supplier,'✅','تم إثبات تسليم الرحلة '+t.id,'المستلم أكّد الاستلام بالكود — الأجرة مستحقة بعد المطابقة','trips',t.supplier);}
  });
  notify('supplier:'+(o.sellerOrg||''),'📦','تم استلام الشحنة '+o.id,'المصنع أكّد الاستلام بالكود — الفحص الفني هو الخطوة التالية','order:'+o.id,o.sellerOrg);
  saveDB();closeSheet();render();
  toast('✅ تم تسجيل الاستلام — أُنشئ محضر استلام، والفحص الفني هو الخطوة التالية','ok');
}

/* ═══════════ ACTIONS ═══════════ */
function updateCartFab(){
  const fab=$('#cartFab');
  if(state.role==='factory'&&state.cart.length&&!(state.cmp&&state.cmp.selected.length)){
    fab.classList.remove('hidden');
    $('#cartCount').textContent=state.cart.length;
    $('#cartTotalMini').textContent=fmt(grandTotal());
  }else fab.classList.add('hidden');
}
function bindView(){
  document.querySelectorAll('[data-action]').forEach(el=>{
    el.onclick=(ev)=>handleAction(el,ev);
  });
  document.querySelectorAll('[data-portal]').forEach(el=>{
    el.onclick=()=>{
      const k=el.dataset.portal;
      if(k==='urgent')sheetUrgent();
      else if(k==='companies'){state.browseType='companies';state.view='browse';render();}
      else if(k==='technicians'){state.browseType='technicians';state.view='browse';render();}
      else if(k==='consultants'){state.browseType='consultants';state.view='browse';render();}
      else{const map={parts:'parts',mro:'mro',raw:'raw',machines:'machines'};state.track=map[k]||'parts';go('catalog');}
    };
  });
  document.querySelectorAll('[data-track]').forEach(el=>el.onclick=()=>{state.track=el.dataset.track;state.cat='كل القطع';state.searchAll=false;render();});
  document.querySelectorAll('[data-cat]').forEach(el=>el.onclick=()=>{state.cat=el.dataset.cat;render();});
  document.querySelectorAll('[data-lang]').forEach(el=>el.onchange=()=>setLang(el.value));
  document.querySelectorAll('[data-cmp-sort]').forEach(el=>el.onchange=()=>{state.cmp.sort=el.value;render();});
  document.querySelectorAll('[data-cmp-cond]').forEach(el=>el.onchange=()=>{state.cmp.cond=el.value;render();});
  document.querySelectorAll('[data-cmp-origin]').forEach(el=>el.onchange=()=>{state.cmp.origin=el.value;render();});
  document.querySelectorAll('[data-cmp-stock]').forEach(el=>el.onchange=()=>{state.cmp.stock=el.value;render();});
  document.querySelectorAll('[data-attach]').forEach(el=>{
    el.onchange=()=>{state.attachments[el.dataset.attach]=el.checked;updateCartFab();};
  });
  document.querySelectorAll('[data-set]').forEach(el=>{
    el.onchange=()=>{
      state.settings[el.dataset.set]=el.checked;
      if(el.dataset.set==='demoMode'){state.settings.demoMode=el.checked;try{localStorage.setItem('ix_demo',el.checked?'1':'0');}catch(e){}return;}
      if(el.dataset.set==='whEnabled'){render();toast(state.settings.whEnabled?'🧾 طُبّقت نسب الاستقطاع على الأساس الصافي':'🧾 أُوقف الاستقطاع — يحتاج تأكيد محاسب','warn');return;}
      if(el.dataset.set==='offline'){
        const nb=$('#netBadge');
        nb.className='net-badge '+(state.settings.offline?'offline':'online');
        nb.querySelector('span').textContent=state.settings.offline?'غير متصل — مزامنة معلقة':'متصل';
        toast(state.settings.offline?'📴 وضع بدون إنترنت مفعّل — 3 عمليات بانتظار المزامنة':'🟢 عاد الاتصال — تمت المزامنة تلقائياً',state.settings.offline?'warn':'ok');
      }else toast(state.settings.whatsapp?'💬 إشعارات واتساب مفعّلة':'🔕 تم إيقاف إشعارات واتساب');
    };
  });
}
function handleAction(el,ev){
  const a=el.dataset.action,id=el.dataset.id,pid=el.dataset.pid,sid=el.dataset.sid,d=+el.dataset.d||0;
  // prevent parent card click (supplier-profile) when tapping inner buttons
  if(['select-supplier','confirm-supplier','qty','remove-cart','chat-supplier','add-cart','quick-add','send-chat','submit-quote','submit-item','gen-otp','save-draft','checkout','save-lead','edit-offer','reconfirm','del-offer','add-item','upload-excel','send-offer','chat-rfq','chat-company','chat-tech','chat-consult','book-tech','book-consult','machine-parts','edit-member','invite-member','payouts','browse-company','order-detail','compatible','add-machine-part','add-all-best','back-catalog','back-home','goto-catalog','goto-orders','goto-cart','goto-leads','goto-store','goto-quotes','goto-techs','urgent-sheet','urgent-submit','scan-result','cmp-sort','cmp-filter','cmp-expand','cmp-toggle','cmp-clear','cmp-open','svc-detail','svc-edit','svc-add','svc-upload','order-advance','lead-detail','award-quote','submit-kyb','verify-otp','axis-open','axis-val','axis-back','goto-axes','compare-quotes','notif-detail','notif-order','notif-track','open-track','ship-nudge','ship-open','sale-open','sale-order','goto-tracking','lc-open','lc-set','goto-lifecycle','notif-quotes','notif-go','gov-open','request-compat','notif-read-all','trip-open','trip-advance','tech-open','tech-advance','tech-accept','tech-permit','tech-permit-save','tech-report','tech-report-save','goto-techs2','tech-detail','trip-proof','trip-proof-save','trip-start','quote-open','goto-trips'].includes(a)) ev?.stopPropagation();
  if(a==='product'){state.selectedProduct=productById(id);state.browseType='product';state.cmp={sort:'price',cond:'all',origin:'all',stock:'all',selected:[],expanded:false};state.view='catalog';render();setTimeout(()=>window.scrollTo(0,60),50);}
  else if(a==='back-catalog'){state.browseType=null;state.selectedProduct=null;state.cmp={sort:'price',cond:'all',origin:'all',stock:'all',selected:[],expanded:false};render();}
  else if(a==='back-home'){state.browseType=null;state.selectedProduct=null;state.cmp={sort:'price',cond:'all',origin:'all',stock:'all',selected:[],expanded:false};go('home');}
  else if(a==='quick-add'){const p=productById(id);
    /* ⚖️ المقارنة على سعر موحّد قبل الضريبة */
    const su=[...p.suppliers].sort((x,y)=>(x.vat?x.price/(1+VAT):x.price)-(y.vat?y.price/(1+VAT):y.price))[0];
    addToCart(p.id,su.id,1);
    toast('🛒 أُضيف عرض '+su.name+' — المقارنة على أساس صافي قبل الضريبة: '+egp(Math.round(su.vat?su.price/(1+VAT):su.price))+' ج.م');}
  else if(a==='scan-result'){closeSheet();state.query='6ES7 214';state.track='parts';go('catalog');toast('⌗ تم التعرف على الباركود: PLC S7-1200 — يعرض 3 موردين','ok');}
  else if(a==='add-all-best'){
    const best=[...state.selectedProduct.suppliers].sort((x,y)=>x.price-y.price)[0];
    addToCart(state.selectedProduct.id,best.id,1);
    render();toast('🛒 أُضيف أفضل عرض ('+best.name+') + خدماتك المحددة للسلة');
  }
  else if(a==='supplier-profile'){const meta=SUPPLIER_META[sid];sheetSupplierProfile(pid,sid);}
  else if(a==='select-supplier'||a==='confirm-supplier'||a==='add-cart'){
    if(!state.cart.find(c=>c.productId===pid&&c.supplierId===sid))addToCart(pid,sid,1);
    else toast('✓ هذا المورد محدد بالفعل في السلة');
    const p=productById(pid),s=supplierOf(p,sid);
    toast('✓ تم تأكيد الاختيار: '+s.name+' — '+egp(priceFor(p,sid,1))+' ج.م / '+p.unit);
    closeSheet();
    if(state.browseType==='product')render();
  }
  else if(a==='chat-supplier'){const s=supplierOf(productById(pid),sid);sheetChat(s.name,'sup'+sid);}
  else if(a==='cmp-expand'){state.cmp.expanded=!state.cmp.expanded;render();}
  else if(a==='cmp-toggle'){
    const s=el.dataset.sid,i=state.cmp.selected.indexOf(s);
    if(i>-1)state.cmp.selected.splice(i,1);
    else{if(state.cmp.selected.length>=3){toast('⚖️ يمكن مقارنة 3 عروض كحد أقصى — أزل واحداً أولاً','warn');return;}state.cmp.selected.push(s);toast('⚖️ أُضيف للمقارنة — حدد حتى 3 عروض');}
    closeSheet();render();
  }
  else if(a==='cmp-clear'){state.cmp.selected=[];closeSheet();render();}
  else if(a==='cmp-open'){sheetCompare(state.selectedProduct,state.cmp.selected);}
  else if(a==='toggle-dark'){
    state.settings.dark=!state.settings.dark;
    try{localStorage.setItem('ix_dark',state.settings.dark?'1':'0');}catch(e){}
    document.body.classList.toggle('dark',state.settings.dark);
    const b=document.getElementById('darkBtn');if(b)b.textContent=state.settings.dark?'☀️ نهاري':'🌙 ليلي';
    toast(state.settings.dark?'🌙 الوضع الليلي مفعّل':'☀️ الوضع النهاري مفعّل');
  }
  else if(a==='wa-toggle'){state.settings.whatsapp=!state.settings.whatsapp;render();toast(state.settings.whatsapp?'💬 إشعارات واتساب مفعّلة':'🔕 تم إيقاف إشعارات واتساب');}
  else if(a==='goto-more'){go('more');}
  else if(a==='switch-portal'){
    state.role=state.role==='factory'?'supplier':'factory';state.view='home';state.cmp={sort:'best',cond:'all',origin:'all',stock:'all',selected:[],expanded:false};
    try{localStorage.setItem('ix_role',state.role);}catch(e){}
    render();
    toast(state.role==='factory'?'🏭 تم التحويل لبوابة المصنع':'📦 تم التحويل لبوابة المورد','ok');
  }
  else if(a==='logout'){
    state.role=null;state.cart=[];state.view='home';state.user=null;state.cmp={sort:'best',cond:'all',origin:'all',stock:'all',selected:[],expanded:false};
    try{localStorage.removeItem('ix_user');}catch(e){}
    $('#shell').classList.add('hidden');$('#splash').classList.remove('hidden');closeSheet();
    setTimeout(toAuth,1200);
    toast('👋 تم تسجيل الخروج');
  }
  else if(a==='qty'){const it=state.cart.find(c=>c.productId===pid&&c.supplierId===sid);
    if(it){const p=productById(pid);
      if(d<0&&p&&p.moq&&it.qty+d<p.moq){state.cart=state.cart.filter(c=>c!==it);toast('📦 أُزيل البند — الكمية أقل من الحد الأدنى '+p.moq,'warn');}
      else{it.qty+=d;if(it.qty<=0)state.cart=state.cart.filter(c=>c!==it);}}if(document.querySelector('.sheet.open')){closeSheet();sheetSupplierProfile(pid,sid);}else render();}
  else if(a==='remove-cart'){state.cart=state.cart.filter(c=>!(c.productId===pid&&c.supplierId===sid));render();toast('تم حذف الصنف من السلة','warn');}
  else if(a==='ship'){state.shipChoice=id;render();}
  else if(a==='checkout'){checkout();}
  else if(a==='save-draft'){
    /* 💾 حفظ المسودة */
    const draft={cart:JSON.parse(JSON.stringify(state.cart)),attachments:{...state.attachments},shipChoice:state.shipChoice,at:Date.now()};
    DB.drafts=(DB.drafts||[]).filter(d=>d.by!==myOrg());
    DB.drafts.unshift({...draft,id:'dr'+Date.now(),by:myOrg()});
    saveDB();
    const ok=!!(DB.drafts[0]);
    toast(ok?'💾 حُفظت المسودة ('+state.cart.length+' أصناف) — يمكنك استكمالها لاحقاً':'⚠️ تعذّر الحفظ — تحقق من مساحة التخزين',ok?'ok':'warn');
  }
  else if(a==='goto-catalog'){state.view='catalog';render();}
  else if(a==='goto-orders'){go('orders');}
  else if(a==='goto-cart'){go('cart');}
  else if(a==='goto-leads'){go('leads');}
  else if(a==='goto-store'){go('store');}
  else if(a==='goto-quotes'){go('quotes');}
  else if(a==='goto-techs'){state.browseType='technicians';state.view='browse';render();}
  else if(a==='urgent-sheet'){sheetUrgent();}
  else if(a==='urgent-submit'){
    const f=state.urgentFlow,p=productById(f.part);
    if(p){
      const req={qty:f.qty,neededBy:f.neededBy,budget:f.budget,payment:f.payment,machine:f.machine,desc:f.desc,photos:f.photos?.length||0};
      DB.leads.unshift({id:'ul'+Date.now(),name:'طلب طوارئ — '+p.name,badge:'blind',sector:'قطع غيار فورية',region:'العاشر من رمضان',match:'🚨 طلب عاجل: '+p.name+(f.qty?' ×'+f.qty:'')+(f.machine?' — '+f.machine:'')+(f.desc?' — '+f.desc.slice(0,40):''),note:'أُرسل من قسم الطلبات الفورية — الأولوية قصوى',need:'توريدات',saved:false,status:'new',req});
      notify('supplier:توريدات','🚨',`طلب طوارئ جديد — ${p.name}`,'قطع غيار فورية من مصنع — الأولوية قصوى','leads');
      saveDB();
    }
    sheetUrgentPartsSent();
  }
  else if(a==='urg-type'){
    state.urgentFlow={type:id,spec:null,sub:null,part:null,desc:'',ptrack:'parts',pcat:'كل القطع',photos:[]};
    if(id==='parts')sheetUrgentParts();else sheetUrgentSpec();
  }
  else if(a==='urg-send'){
    const f=state.urgentFlow;
    const need='فردي';
    const title=f.type==='tech'?'طلب فني ميداني':'طلب مهندس استشاري';
    const specLabel=(URG_SPECS[f.type]||[]).find(s=>s.id===f.spec)?.label||'';
    const req={machine:f.machine,downtime:f.downtime,partsAvail:f.partsAvail,visitWindow:f.visitWindow,scope:f.scope,deliverables:f.deliverables,timeline:f.timeline,desc:f.desc,photos:f.photos?.length||0,spec:specLabel,sub:f.sub};
    DB.leads.unshift({id:'ul'+Date.now(),name:title,badge:'blind',sector:f.type==='tech'?'صيانة ميدانية':'استشارات هندسية',region:'العاشر من رمضان',match:'🚨 '+specLabel+' — '+(f.sub||'')+(f.machine?' — '+f.machine:'')+(f.desc?' — '+f.desc.slice(0,40):''),note:'أُرسل من قسم الطلبات الفورية — الأولوية قصوى',need,saved:false,status:'new',req});
    notify('supplier:'+need,'🚨',`طلب ${need==='فردي'?'فني':'مهندس'} طارئ جديد`,specLabel||'بلاغ طوارئ','leads');
    saveDB();
    sheetUrgentSent();
  }
  else if(a==='urg-voice'){
    const b=el,ta=document.getElementById('urgDesc');
    b.textContent='🔴 جاري الاستماع…';b.disabled=true;
    setTimeout(()=>{
      const sample=URG_VOICE[state.urgentFlow.type]||URG_VOICE.parts;
      if(ta){ta.value=sample;state.urgentFlow.desc=sample;}
      b.textContent='🎤 تم النسخ — عدّل لو حابب';b.disabled=false;
      toast('🎙️ تم تحويل الصوت لنص — راجعه قبل الإرسال');
    },1600);
  }
  else if(a==='urgent-back'){sheetUrgent();}
  else if(a==='urg-photo-del'){state.urgentFlow.photos.splice(+el.dataset.idx,1);state.urgentFlow.type==='parts'?sheetUrgentParts():sheetUrgentSpec();}
  else if(a==='urg-view-offers'){
    const p=productById(state.urgentFlow.part);
    closeSheet();
    if(p){state.selectedProduct=p;state.browseType='product';state.cmp={sort:'price',cond:'all',origin:'all',stock:'all',selected:[],expanded:false};state.view='catalog';render();}
    else go('catalog');
    toast('📂 العروض تُحدَّث الآن — الموردون المُشعَرون يضيفون عروضهم');
  }
  else if(a==='order-detail'){const o=DB.orders.find(x=>x.id===id);if(o)sheetOrderDetail(o);}
  else if(a==='order-advance'){
    if(!requirePerm('order.advance.own','تحريك حالة الطلب يحتاج دور عمليات/مبيعات مخوّل'))return;
    const o=DB.orders.find(x=>x.id===id);
    const mine=o&&(o.sellerOrg===myOrg()||o.assignedTo===myOrg());
    if(!mine){toast('🔒 هذا الطلب غير مسند إلى جهتك','warn');return;}
    /* 🔗 آلة حالات: المورد لا يتخطى الاستلام/الفحص — الحد الأقصى هو «الشحن» ثم ينتقل الإثبات للمشتري */
    const supplierMax=Math.max(1,o?o.steps.findIndex(s=>/الشحن|التسليم/.test(s)):1);
    if(o&&o.step>=supplierMax){toast('🔒 المراحل التالية تُثبتها بوابة المصنع أو الجودة — لا يستطيع المورد دفع الطلب للتسليم','warn');return;}
    if(o&&o.step<o.steps.length-1){
      o.step++;o.status=o.steps[o.step];
      DB.audit=DB.audit||[];DB.audit.push({at:Date.now(),by:myOrg(),role:myRoleKey(),action:'order.step',order:o.id,to:o.status});
      notify('factory','🚚',`تحديث حالة الطلب ${o.id}`,`المرحلة الحالية: ${o.status}`,'order:'+o.id);
      if(o.step>=2)notify('supplier:شحن','🚚',`طلب شحن ${o.id} — ${o.status}`,'الشحنة في مرحلة «'+o.status+'» — قدّم عرض النقل','leads');
      saveDB();closeSheet();render();toast('✅ تم تأكيد التجهيز — المشتري تلقى إشعاراً','ok');
    }
  }
  else if(a==='trip-reassign'){
    const t=(DB.trips||[]).find(x=>x.id===id&&x.supplier===myOrg());
    if(!t)return;
    const list=COURIERS[myOrg()]||[];
    if(list.length<1){toast('لا يوجد مندوبون مسجلون لهذه الجهة — أضفهم من إعدادات الأسطول','warn');return;}
    openSheet(sheetWrap('🔄 تغيير مندوب الرحلة',t.id,
      list.map(c=>`<div class="card pad" style="margin-bottom:8px;cursor:pointer" data-action="trip-set-courier" data-id="${t.id}" data-name="${esc(c.name)}">
        <div style="display:flex;justify-content:space-between;align-items:center">
          <b style="font-size:12px">${esc(c.name)}</b>
          <span class="badge b-blue">${esc(c.plate)}</span>
        </div>
        <div style="font-size:11px;color:var(--mut);margin-top:4px">${esc(c.role)} • <span dir="ltr">${esc(c.phone)}</span> • ${esc(c.vehicle)}</div>
      </div>`).join('')+`<button class="btn btn-ghost mt8" onclick="closeSheet()">إلغاء</button>`));
  }
  else if(a==='trip-set-courier'){
    const t=(DB.trips||[]).find(x=>x.id===id&&x.supplier===myOrg());
    const c=(COURIERS[myOrg()]||[]).find(x=>x.name===el.dataset.name);
    if(!t||!c)return;
    t.courier=c;t.timeline.push({at:Date.now(),stage:t.stage,by:'تعيين المندوب: '+c.name});
    const o=(DB.orders||[]).find(x=>x.id===t.orderId);
    if(o&&o.shipping)o.shipping.courier=c;
    notify('factory','👤','تحديث مندوب التوصيل',c.name+' • '+c.phone+' — رحلة '+t.id,o?('order:'+o.id):'');
    DB.audit=DB.audit||[];DB.audit.push({at:Date.now(),by:myOrg(),role:myRoleKey(),action:'trip.courier',order:t.id});
    saveDB();closeSheet();sheetTrip(t.id);toast('👤 تم تعيين '+c.name+' على الرحلة','ok');
  }
  else if(a==='tech-open'){sheetTech(id);}
  else if(a==='tech-advance'){advanceTech(id);}
  else if(a==='tech-accept'){acceptTech(id);}
  else if(a==='tech-permit'){
    openSheet(sheetWrap('📝 تصريح العمل والعزل','يُسجّل قبل بدء التنفيذ — للمسؤولية والسلامة',
      `<input id="permitNo" placeholder="رقم تصريح العمل" style="${inpSt}">
       <label style="display:flex;gap:8px;align-items:center;font-size:12px;margin-top:10px"><input type="checkbox" id="permitLoto" style="width:18px;height:18px"> تم عزل الطاقة وقفلها (LOTO)</label>
       <label style="display:flex;gap:8px;align-items:center;font-size:12px;margin-top:8px"><input type="checkbox" id="permitPPE" style="width:18px;height:18px"> أدوات ومهمات السلامة متوفرة بالموقع</label>
       <button class="btn btn-primary mt10" data-action="tech-permit-save" data-id="${id}" style="width:100%">حفظ التصريح</button>
       <button class="btn btn-ghost btn-sm mt8" onclick="closeSheet()">إلغاء</button>`));
  }
  else if(a==='tech-permit-save'){
    const o=(DB.orders||[]).find(x=>x.id===id&&x.tech);
    if(!o)return;
    if(!$('#permitLoto')?.checked||!$('#permitPPE')?.checked){toast('يجب تأكيد العزل ومهمات السلامة','warn');return;}
    o.tech.permit={no:($('#permitNo')?.value||'').trim()||'—',loto:true,ppe:true,at:new Date().toLocaleString('ar-EG'),by:(state.user&&state.user.name)||myOrg()};
    o.tech.stage=4;o.tech.timeline.push({at:Date.now(),stage:4,by:myOrg()});
    saveDB();closeSheet();sheetTech(o.id);toast('📝 سُجّل التصريح — يمكنك تقرير التنفيذ عند الانتهاء','ok');
  }
  else if(a==='tech-report'){
    openSheet(sheetWrap('📋 تقرير التنفيذ والاختبار','يُرفع للمصنع لقبول العمل',
      `<textarea id="reportNote" rows="3" placeholder="ما تم تنفيذه — القطع المستبدلة — أي ملاحظات" style="${inpSt}"></textarea>
       <label style="display:flex;gap:8px;align-items:center;font-size:12px;margin-top:10px"><input type="checkbox" id="reportTest" style="width:18px;height:18px"> تم اختبار التشغيل بنجاح</label>
       <button class="btn btn-primary mt10" data-action="tech-report-save" data-id="${id}" style="width:100%">رفع التقرير للمصنع</button>
       <button class="btn btn-ghost btn-sm mt8" onclick="closeSheet()">إلغاء</button>`));
  }
  else if(a==='tech-report-save'){
    const o=(DB.orders||[]).find(x=>x.id===id&&x.tech);
    if(!o)return;
    const note=($('#reportNote')?.value||'').trim();
    if(!note){toast('اكتب ملخص التنفيذ','warn');return;}
    if(!$('#reportTest')?.checked){toast('أكّد اختبار التشغيل قبل رفع التقرير','warn');return;}
    o.tech.report={note,tested:true,at:new Date().toLocaleString('ar-EG'),by:(state.user&&state.user.name)||myOrg()};
    o.tech.stage=5;o.tech.timeline.push({at:Date.now(),stage:5,by:myOrg()});
    DB.audit=DB.audit||[];DB.audit.push({at:Date.now(),by:myOrg(),role:myRoleKey(),action:'tech.report',order:o.id});
    notify('factory','📋','تقرير تنفيذ جاهز للقبول '+o.id,note.slice(0,50),'tech:'+o.id,'',{kind:'order',id:o.id});
    saveDB();closeSheet();sheetTech(o.id);render();toast('📋 رُفع التقرير — بانتظار قبول المصنع','ok');
  }
  else if(a==='goto-techs2'){state.view='tech';render();}
  else if(a==='tech-detail'){sheetTech(id);}
  else if(a==='trip-open'){sheetTrip(id);}
  else if(a==='ship-open'){sheetTrip(id);}
  else if(a==='sale-open'){sheetSaleOrder(id);}
  else if(a==='lc-open'){sheetLifecycle(el.dataset.order,el.dataset.cycle);}
  else if(a==='lc-set'){
    const o=DB.orders.find(x=>x.id===el.dataset.order);
    const cyc=el.dataset.cycle,outId=el.dataset.out;
    if(!o||!LC[cyc])return;
    setLcOutcome(o.id,cyc,outId);
    DB.audit=DB.audit||[];DB.audit.push({at:Date.now(),by:myOrg(),role:myRoleKey(),action:'lifecycle.outcome',order:o.id,cycle:cyc,outcome:outId});
    saveDB();render();toast('✅ سُجّلت الحالة النهائية: '+(LC[cyc].outcomes.find(x=>x.id===outId)||{}).label,'ok');
    closeSheet();sheetLifecycle(o.id,cyc);
  }
  else if(a==='sale-order'){const o=DB.orders.find(x=>x.id===id);if(o&&myOrders().includes(o)){closeSheet();sheetOrderDetail(o,{focus:true});}else toast('🔒 الطلب يخص جهة أخرى','warn');}
  else if(a==='goto-tracking'){closeSheet();state.view='tracking';render();}
  else if(a==='goto-lifecycle'){closeSheet();state.view='lifecycle';render();}
  else if(a==='trip-advance'){advanceTrip(id);}
  else if(a==='trip-proof'){
    const t=(DB.trips||[]).find(x=>x.id===id);
    if(!t){return;}
    openSheet(sheetWrap('📷 إثبات التحميل','الكمية والحالة الظاهرية للحمولة',
      `<input id="proofQty" placeholder="الكمية المحمّلة (عدد الشاحنات/الطرود)" style="${inpSt}">
       <input id="proofNote" placeholder="ملاحظة: حالة التغليف / ختم المورد" style="${inpSt};margin-top:8px">
       <label style="display:flex;gap:8px;align-items:center;font-size:12px;margin-top:10px">
         <input type="checkbox" id="proofSeal" style="width:18px;height:18px"> الختم سليم ورقم التشغيلة مطابق للمستند
       </label>
       <button class="btn btn-primary mt10" data-action="trip-proof-save" data-id="${id}" style="width:100%">حفظ الإثبات</button>
       <button class="btn btn-ghost btn-sm mt8" onclick="closeSheet()">إلغاء</button>`));
  }
  else if(a==='trip-proof-save'){
    const t=(DB.trips||[]).find(x=>x.id===id&&x.supplier===myOrg());
    if(!t)return;
    const qty=($('#proofQty')?.value||'').trim();
    if(!qty){toast('أدخل الكمية المحمّلة','warn');return;}
    if(!$('#proofSeal')?.checked){toast('يجب تأكيد سلامة الختم قبل التحميل','warn');return;}
    t.proofs.pickup={qty,note:($('#proofNote')?.value||'').trim(),seal:true,at:new Date().toLocaleString('ar-EG'),by:(state.user&&state.user.name)||myOrg()};
    saveDB();closeSheet();sheetTrip(t.id);
    toast('📷 سُجل إثبات التحميل — يمكنك تأكيد المغادرة','ok');
  }
  else if(a==='goto-trips'){state.view='trips';render();}
  else if(a==='trip-start'){startTrip(id);}
  else if(a==='quote-open'){quoteDetail(id);}
  else if(a==='verify-otp'){
    if(!requirePerm('receipt.confirm','تسجيل الاستلام يحتاج دور المستلم المخوّل'))return;
    const o=DB.orders.find(x=>x.id===id);
    if(!o)return;
    openSheet(sheetWrap('📥 تسجيل الاستلام','أدخل كود الاستلام الظاهر لدى المستلم على البوابة',
      `<div class="card pad" style="margin-bottom:12px">
         <div class="kv"><span class="muted">أمر الشراء</span><b style="font-size:11.5px">${esc(o.id)}</b></div>
         <div class="kv"><span class="muted">المورد</span><b style="font-size:11.5px">${esc(o.sellerOrg||'—')}</b></div>
         <div class="kv"><span class="muted">بنود الشحنة</span><b style="font-size:11px">${(o.items||[]).length} بند</b></div>
       </div>
       <input id="otpInput" inputmode="numeric" maxlength="6" placeholder="● ● ● ● ● ●" style="width:100%;text-align:center;letter-spacing:10px;font-size:24px;font-weight:900;padding:14px;border:1.5px solid var(--line);border-radius:14px">
       <div class="step-note">المحاولات محدودة، والكود يُستهلك مرة واحدة. الاستلام الكمي لا يساوي قبولاً فنياً — يبقى الفحص على الجودة/الصيانة.</div>
       <button class="btn btn-success mt10" onclick="closeSheet();takeDelivery('${o.id}',document.getElementById('otpInput')?document.getElementById('otpInput').value:'')">تأكيد الاستلام</button>
       <button class="btn btn-ghost btn-sm mt8" onclick="closeSheet()">إلغاء</button>`));
  }
  else if(a==='gen-otp'){
    if(!requirePerm('receipt.confirm','إصدار كود الاستلام يحتاج دور مستلم مخوّل (أمين مخزن/مالك)'))return;
    const o=DB.orders.find(x=>x.id===id);
    if(!o){toast('الطلب غير موجود','warn');return;}
    if(o.otp&&o.otp.used){toast('🔒 هذا الكود استُهلك بالفعل — لا يمكن إعادة استخدامه','warn');return;}
    const code=String(Math.floor(100000+Math.random()*900000));
    o.otp={code,exp:Date.now()+10*60*1000,used:false,issued:true,tries:0,boundTo:o.id,boundToParty:myOrg(),by:(state.user&&state.user.name)||myOrg(),at:Date.now()};
    DB.audit=DB.audit||[];DB.audit.push({at:Date.now(),by:myOrg(),action:'otp.issue',order:o.id});
    saveDB();sheetOrderDetail(o);
    toast('🔐 أُنشئ كود استلام مرتبط بالشحنة '+o.id+' — صالح 10 دقائق ومرة واحدة','ok');
  }
  else if(a==='award-quote'){const q=DB.quotes.find(x=>x.id===id);if(q&&String(q.rfqId||'').startsWith('sl-')){
    // 🚚 ترسية عرض شحن — تُسند لكل أوامر الشراء الخاصة بطلب الشحن هذا
    const linked=(DB.shipLinks&&Object.entries(DB.shipLinks).find(([g])=>('sl-'+g.slice(0,14))===q.rfqId))||null;
    const linkedIds=linked?linked[1]:[];
    let o=DB.orders.find(x=>x.id===q.rfqId.slice(3))||(linkedIds.length?DB.orders.find(x=>linkedIds.includes(x.id)):null);
    DB.quotes.forEach(x=>{if(x.rfqId===q.rfqId)x.status=x.id===q.id?'won':'lost'});
    const courier=pickCourier(q.supplier);
    const targets=linkedIds.length?DB.orders.filter(x=>linkedIds.includes(x.id)):(o?[o]:[]);
    targets.forEach(t=>{
      t.shipping={supplier:q.supplier,price:q.price,eta:q.details?.qTransit||'',vehicle:q.details?.qVehicle||'',status:'won',time:'الآن',courier,groupId:linked?linked[0]:''};
      t.status='الشحن مُرسّى — '+q.supplier;
    });
    if(o=targets[0]||o){notify('factory','👤','تعيين مندوب التوصيل',(courier?courier.name+' • '+courier.phone+' — ':'')+q.supplier,'order:'+o.id);}
    saveDB();notify('factory','🚚','تم ترسية عرض الشحن',q.supplier+' — '+egp(q.price)+' ج.م — على '+q.rfqId.slice(3),'order:'+(o?o.id:''));
    notify('supplier:'+q.supplier,'✅','فزت بعرض الشحن 🎉',q.title+' — '+egp(q.price)+' ج.م — التفاصيل في طلباتك','orders',q.supplier);
    DB.quotes.filter(x=>x.rfqId===q.rfqId&&x.id!==q.id&&!x.competitor).forEach(x=>notify('supplier:'+x.supplier,'📋','لم تُرسَ عليك الشحنة','تمت الترسية لناقل آخر — نعتذر','quotes',x.supplier));
    closeSheet();if(o)sheetOrderDetail(o);render();
  }else if(q){
    if(!requirePerm('quote.award','الترسية تحتاج دور مشتريات/مالك مخوّل — لا يرسّي المورد على نفسه'))return;
    q.status='won';DB.quotes.forEach(x=>{if(x.rfqId===q.rfqId&&x.id!==q.id)x.status='lost'});
    /* ⚖️ الكمية × سعر الوحدة + الضريبة والاستقطاع */
    const needQty=+(String(DB.leads.find(l=>l.id===q.rfqId)?.req?.qty||'').match(/\d+/)||[1])[0];
    const qty=Math.max(1,needQty);
    const unit=q.price||0, net=unit*qty, vat=Math.round(net*VAT), wh=Math.round(net*0.01);
    DB.orders.unshift({id:'PO-AW-'+q.id,title:'أمر شراء — '+q.title,total:Math.round(net+vat-wh),status:'تم الترسية',step:1,steps:['تم الترسية','قبول المورد وحجز المخزون','تجهيز','شحن','استلام وبوابة','فحص وقبول فني'],meta:'عرض '+q.supplier+' — '+egp(unit)+' ج.م/وحدة × '+qty+' = '+egp(net)+' ج.م صافي • مرجع '+q.rfqId,date:'الآن',lines:[{productName:q.title,qty,unit:'وحدة',unitPrice:unit,vatIncl:false}],items:[{name:q.title,price:unit,qty}],invoice:{sub:net,svc:0,vat,vIncl:0,whTots:{goods:wh},wh,ship:0,total:Math.round(net+vat-wh)},otp:null,rfqId:q.rfqId,forTypes:[q.need||'توريدات'],buyerOrg:myOrg(),sellerOrg:q.supplier});
    state.userAwardedLead=q.rfqId; /* بعد الترسية تُكشف الهوية — للمشتري والطرف الفائز فقط */
    pushShippingLead('PO-AW-'+q.id,q.title,[q.title]);saveDB();notify('factory','🏆','تمت ترسية العرض','أمر شراء PO-AW-'+q.id+' صدر لـ '+q.supplier,'order:PO-AW-'+q.id);notify('supplier:شحن','🚚','طلب شحن — أمر شراء مُرسّى',''+q.title+' — بانتظار عرض النقل','leads');notify('supplier:'+q.supplier,'✅','تم ترسية عرضك 🎉',''+(q.title||'طلبك')+' — مبروك! أمر الشراء في «طلباتي»','orders');DB.quotes.filter(x=>x.rfqId===q.rfqId&&x.id!==q.id&&!x.competitor).forEach(x=>notify('supplier:'+x.supplier,'📋','لم تُرسَ عليك هذه المرة','تمت الترسية لمورد آخر على «'+(x.title||'الطلب')+'» — نعتذر، كان عرضك منافساً','quotes'));closeSheet();sheetOrderDetail(DB.orders[0]);render();}}
  else if(a==='compare-quotes'){sheetCompareQuotes(id);}
  else if(a==='notif-detail'){sheetNotifDetail(+el.dataset.idx);}
  else if(a==='notif-order'){const o=DB.orders.find(x=>x.id===id);closeSheet();if(o)sheetOrderDetail(o);}
  else if(a==='ship-nudge'){
    const o=DB.orders.find(x=>x.id===id);
    if(!o||!o.shipping){toast('لا شحنة مُرسّاة على هذا الأمر','warn');return;}
    /* التذكير يذهب لدور عمليات الناقل المُرسّى فقط */
    notify('supplier:شحن','🔔','تذكير: ابدأ رحلة الشحنة',o.id+' — '+o.buyerOrg+' بانتظار بدء التنفيذ','orders',o.shipping.supplier,{kind:'order',id:o.id});
    DB.audit=DB.audit||[];DB.audit.push({at:Date.now(),by:myOrg(),role:myRoleKey(),action:'ship.nudge',order:o.id});
    saveDB();toast('🔔 أُرسل تذكير إلى '+o.shipping.supplier+' لبدء الرحلة','ok');
  }
  else if(a==='open-track'){const o=DB.orders.find(x=>x.id===id);if(o&&myOrders().includes(o)){closeSheet();sheetOrderDetail(o,{focus:true});}else toast('🔒 الطلب يخص جهة أخرى','warn');}
  else if(a==='notif-track'){
    const tid=el.dataset.trip, oid=el.dataset.order;
    if(oid){const o=DB.orders.find(x=>x.id===oid);
      if(!o){toast('المستند غير متاح لهذا الحساب','warn');return;}
      const mine=myOrders().includes(o)||(o.tech&&myTechOrders().includes(o));
      if(!mine){toast('🔒 الطلب يخص جهة أخرى','warn');return;}
      /* جهة التركيبات: تُفتح على أمر العمل مباشرةً */
      if(state.role!=='factory'&&o.tech&&(o.tech.company===myOrg()||o.sellerOrg===myOrg())&&!orderShipTrips(o).length){
        closeSheet();sheetTech(o.id);return;}
      closeSheet();sheetOrderDetail(o,{focus:true});return;}
    if(tid){const tr=(DB.trips||[]).find(x=>x.id===tid);
      if(!tr){toast('الرحلة غير متاحة','warn');return;}
      if(tr.supplier===myOrg()){closeSheet();sheetTrip(tr.id);return;}
      const o=DB.orders.find(x=>x.id===tr.orderId)||DB.orders.find(x=>x.groupId&&x.groupId===tr.groupId);
      if(state.role==='factory'&&o&&myOrders().includes(o)){closeSheet();sheetOrderDetail(o,{focus:true});return;}
      toast('🔒 هذه الرحلة تخص ناقلاً آخر','warn');return;}
    toast('لا توجد تفاصيل مرتبطة بهذا الإشعار','warn');
  }
  else if(a==='notif-quotes'){closeSheet();go(state.role==='factory'?'home':'quotes');}
  else if(a==='notif-go'){closeSheet();let l=el.dataset.link||'home';const F=['home','catalog','cart','orders','browse','axes','profile'],S=['home','leads','store','quotes','profile'];const ok=state.role==='factory'?F.includes(l):S.includes(l);if(!ok)l=state.role==='factory'?(l==='quotes'||l==='leads'?'home':'orders'):'home';go(l);}
  else if(a==='submit-kyb'){closeSheet();toast('📄 وثائق KYB أُرسلت للمراجعة — ستُوثّق خلال 48 ساعة');}
  else if(a==='axis-open'){state.browseAxis=el.dataset.axis;state.axisVal=null;state.view='axes';render();}
  else if(a==='axis-val'){state.axisVal=el.dataset.val;render();}
  else if(a==='axis-back'){state.browseAxis=null;state.axisVal=null;render();}
  else if(a==='goto-axes'){state.view='axes';state.browseAxis=null;state.axisVal=null;render();}
  else if(a==='compatible'){sheetCompatible();}
  else if(a==='add-machine-part'){closeSheet();state.track='parts';state.query='';go('catalog');toast('⚙️ أُضيفت قطع غيار ماكينات '+el.dataset.name+' للعرض');}
  else if(a==='machine-parts'){state.track='parts';state.cat='كل القطع';state.query=el.dataset.name||'';go('catalog');toast('⚙️ عرض قطع غيار متوافقة مع '+el.dataset.name);}
  else if(a==='edit-member'){sheetWrap?openSheet(sheetWrap('✏️ صلاحيات العضو',el.dataset.name,`<div style="display:flex;flex-direction:column;gap:10px"><select style="padding:12px;border:1.5px solid var(--line);border-radius:12px;font-family:inherit"><option>مالك — كامل الصلاحيات</option><option>مسؤول مشتريات</option><option>أمين مخزن وبوابة</option><option>مهندس صيانة</option></select><button class="btn btn-primary" onclick="closeSheet();toast('تم تحديث الصلاحيات')">حفظ</button></div>`)):null;}
  else if(a==='invite-member'){openSheet(sheetWrap('👤 دعوة عضو','أضف عضو فريق بصلاحيات محددة',`<div style="display:flex;flex-direction:column;gap:10px"><input placeholder="رقم الموبايل أو البريد" style="padding:12px;border:1.5px solid var(--line);border-radius:12px;font-size:13px"><select style="padding:12px;border:1.5px solid var(--line);border-radius:12px;font-family:inherit"><option>مسؤول مشتريات</option><option>مهندس مبيعات</option><option>أمين مخزن</option><option>مهندس صيانة</option></select><button class="btn btn-primary" onclick="closeSheet();toast('📩 تم إرسال الدعوة')">إرسال الدعوة</button></div>`));}
  else if(a==='payouts'){openSheet(sheetWrap('💳 سجل المدفوعات','مستحقاتك وفواتيرك الضريبية',myOrders().slice(0,3).map(o=>`<div class="kv"><span>${o.id}</span><b>${fmt(o.total)}</b></div>`).join('')||'<div class="empty">لا مستحقات مسجلة لجهتك</div>'+`<div class="divider"></div><div class="kv"><span>إجمالي المستحقات المسندة</span><b style="color:var(--green)">${fmt(myOrders().reduce((a,o)=>a+(o.total||0),0))}</b></div><button class="btn btn-ghost mt10" onclick="closeSheet()">إغلاق</button>`));}
  else if(a==='request-compat'){
    if(!requirePerm('doctor.simulate','طلب المراجعة الهندسية يحتاج دور مشتريات/مالك'))return;
    const p=state.selectedProduct;
    DB.compat=DB.compat||[];
    DB.compat.push({id:'cx'+Date.now(),product:p?p.part:'—',machine:el.dataset.name,state:'pending',by:(state.user&&state.user.name)||myOrg(),at:Date.now(),scope:'فحص جهد/I-O/إصدار + خطة رجوع'});
    saveDB();closeSheet();
    toast('📝 أُرسل طلب مراجعة هندسية لـ '+el.dataset.name+' — تبقى الحالة «غير متحقق» حتى توقيع مهندس معتمد','ok');
  }
  else if(a==='browse-company'){state.browseType=null;state.track='parts';go('catalog');toast('🏢 تعرض الآن عروض '+DIRECTORY.companies[+el.dataset.idx].name+' — فلترة تلقائية');}
  else if(a==='browse-technicians'||a==='chat-tech'||a==='book-tech'){
    const t=TECHNICIANS[+el.dataset.idx];
    if(a==='chat-tech')sheetChat(t.name,'tech'+el.dataset.idx);
    else if(a==='book-tech'){state.attachments.tech=true;updateCartFab();render();toast('📅 تم حجز '+t.name+' كبند خدمة (لا يُضاف أي قطعة غيار تلقائياً) — +'+fmt(SERVICE_FEE.tech),'ok');}
    else toast('🔧 سيفتح ملف الفني الكامل');
  }
  else if(a==='chat-consult'){const c=CONSULTANTS[+el.dataset.idx];sheetChat(c.name,'cons'+el.dataset.idx);}
  else if(a==='book-consult'){state.attachments.consult=true;updateCartFab();render();toast('📅 تم حجز جلسة '+CONSULTANTS[+el.dataset.idx].name+' — أضفناها كخدمة في سلتك (+1,500 ج.م)','ok');}
  else if(a==='chat-company'){sheetChat(DIRECTORY.companies[+el.dataset.idx].name,'comp'+el.dataset.idx);}
  else if(a==='chat-rfq'){
    const env=supplierEnv();
    const r=DB.rfqs.find(x=>x.id===id)||env.quoteItems?.find(x=>x.id===id)||DB.leads.find(x=>x.id===id);
    sheetChat('عميل — '+(r?.from||r?.name||'طلب'), 'rfq'+id);
  }
  else if(a==='send-offer'){sheetQuoteForm(id);}
  else if(a==='svc-detail'){sheetServiceDetail(id);}
  else if(a==='svc-edit'){sheetServiceEdit(id);}
  else if(a==='svc-add'){toast('➕ نموذج الخدمة لـ '+supplierEnv().label,'ok');}
  else if(a==='svc-upload'){toast('📊 رفع كتالوج الخدمات —'+supplierEnv().label,'ok');}
  else if(a==='submit-quote'){
    const price=$('#qPrice').value||'—';
    const env=supplierEnv();
    const lead=DB.leads.find(l=>l.id===id);
    const rfq=DB.rfqs.find(r=>r.id===id);
    const quoteItem=env.quoteItems?.find(r=>r.id===id);
    const reqTitle=lead?lead.name:(rfq?rfq.title:(quoteItem?quoteItem.title:'طلب'));
    const reqFrom=lead?lead.sector:(rfq?rfq.from:(quoteItem?quoteItem.from:'عميل محتمل'));
    let need=lead?.need;
    if(!need&&quoteItem)need=env.key==='shipping'?'شحن':env.key==='install'?'تركيبات':env.key==='freelance'?'فردي':'توريدات';
    if(!need)need='توريدات';
    // تفاصيل العرض الإضافية حسب نوع الطلب (شحن/خدمة/توريدات)
    const details={};
    ['qVehicle','qQty','qUnit','qTransit','qCover','qNote','qScope','qWarranty','qMin','qVat','qEta'].forEach(k=>{const el2=document.getElementById(k);if(el2&&el2.value)details[k]=el2.value;});
    DB.quotes.unshift({id:'qt'+Date.now(),rfqId:id,need,title:reqTitle,from:reqFrom,price:+price||0,supplier:state.user?state.user.co:env.company,time:'الآن',status:'new',details});
    if(lead)lead.status='quoted';
    if(rfq)rfq.quoted=true;
    notify('factory','💰',`عرض سعر جديد — ${state.user?state.user.co:env.company}`,`${reqTitle} • السعر: ${price} ج.م`,'quotes');
    notify('supplier','✅','تم إرسال عرضك بنجاح',`${reqTitle} • السعر: ${price} ج.م`,'quotes',state.user?state.user.co:env.company);
    saveDB();
    // 🏁 عروض منافسين — تُفعّل في بيئة العرض الداخلية فقط
    const comps=demoModeOn()?(COMPETITORS[need]||[]):[];
    const base=+price||1000;
    comps.slice(0,2).forEach((c,i)=>{
      setTimeout(()=>{
        const cp=Math.round(base*c.factor);
        DB.quotes.unshift({id:'cq'+Date.now()+i,rfqId:id,need,title:reqTitle,from:reqFrom,price:cp,supplier:c.name,time:'منذ '+(i+1)+' دقيقة',status:'new',competitor:true,eta:c.eta,warranty:c.warranty,rating:c.rating});
        notify('factory','🏁',`عرض منافس — ${c.name}`,`${reqTitle} • ${egp(cp)} ج.م • ${c.eta}`,'quotes');
        saveDB();
      },4500+i*3500);
    });
    closeSheet();
    toast(`✅ تم إرسال عرضك بسعر ${price} ج.م — وصل للمشتري فوراً مع إشعار داخل التطبيق`,'ok');
    if(demoModeOn())setTimeout(()=>toast('🏁 وصل عرض منافس على نفس الطلب — قارن عروضك في الرئيسية','warn'),9000);
  }
  else if(a==='send-chat'){
    const key=el.dataset.key,input=$('#chatInput');
    if(input.value.trim()){state.chatLog[key].push({from:'me',text:input.value.trim()});
      const box=document.querySelector('#chatBox');
      const bub=document.createElement('div');
      bub.style.cssText='align-self:flex-end;background:#DBEAFE;border-radius:14px;padding:9px 13px;font-size:12px;max-width:80%;line-height:1.6';
      bub.textContent=input.value.trim(); /* textContent — لا حقن HTML */
      box.appendChild(bub);
      box.scrollTop=box.scrollHeight;input.value='';
      setTimeout(()=>{state.chatLog[key].push({from:'them',text:'تمام، أراجع العرض وأرد عليك خلال ساعة'});
        box.innerHTML+=`<div style="align-self:flex-start;background:#F1F5F9;border-radius:14px;padding:9px 13px;font-size:12px;max-width:80%">تمام، أراجع العرض وأرد عليك خلال ساعة</div>`;box.scrollTop=box.scrollHeight;},1200);
    }
  }
  else if(a==='save-lead'){const l=DB.leads.find(x=>x.id===id);if(l){state.savedLeads.has(id)?state.savedLeads.delete(id):state.savedLeads.add(id);saveDB();render();toast(state.savedLeads.has(id)?'★ تم حفظ العميل في المتابعة':'☆ أُزيل من المتابعة');}}
  else if(a==='approve-po'){
    if(!requirePerm('order.approve','اعتماد الميزانية يحتاج دور معتمد/مالك المنشأة'))return;
    const o=DB.orders.find(x=>x.id===id&&x.buyerOrg===myOrg());
    if(!o){toast('أمر الشراء غير موجود في جهتك','warn');return;}
    if(!o.pendingApproval){toast('هذا الأمر معتمد بالفعل','warn');return;}
    o.pendingApproval=false;o.status='معتمد — صادر للمورد';
    DB.audit=DB.audit||[];DB.audit.push({at:Date.now(),by:myOrg(),role:myRoleKey(),action:'po.approve',order:o.id,amount:o.total});
    notify('supplier:توريدات','📦','أمر شراء معتمد '+o.id,'صادر من '+myOrg()+' — ابدأ التجهيز','order:'+o.id,o.sellerOrg);
    saveDB();render();
    toast('✅ اعتُمد أمر الشراء '+o.id+' وأُبلغ المورد','ok');
  }
  else if(a==='gov-open'){sheetGovernance();}
  else if(a==='notif-read-all'){
    notifsForMe().forEach(n=>n.unread=false);saveDB();closeSheet();render();
    toast('✅ تم تحديد إشعاراتك كمقروءة — إشعارات الجهات الأخرى لم تتأثر','ok');
  }
  else if(a==='lead-detail'){const l=DB.leads.find(x=>x.id===id);if(l)sheetLeadDetail(l);}
  else if(a==='add-item'){sheetAddItem();}
  else if(a==='submit-item'){
    const n=$('#niName').value.trim()||'صنف جديد';
    PRODUCTS.push({id:'px'+Date.now(),name:n,nameEn:n,track:$('#niTrack').value,cat:'جديد',part:$('#niPart').value||'—',cas:'—',unit:'قطعة',emoji:'📦',desc:'صنف منشور حديثاً عبر متجر المورد.',suppliers:[{id:'sx'+Date.now(),name:'الشركة الهندسية للأتمتة',badge:'وكيل معتمد',price:+($('#niPrice').value)||1000,vat:false,stock:'متوفر',dist:1.2,warranty:365,eta:1,rating:5.0,tiers:[[1,+($('#niPrice').value)||1000]]}]});
    closeSheet();render();toast('📦 تم نشر «'+n+'» — يظهر الآن في الكتالوج');
  }
  else if(a==='edit-offer'){const o=SUPPLIER_OFFERS.find(x=>x.id===id);openSheet(sheetWrap('✏️ تعديل العرض',productById(o.p).name,`<div style="display:flex;flex-direction:column;gap:10px"><input type="number" value="${o.price}" style="padding:12px;border:1.5px solid var(--line);border-radius:12px"><input type="number" value="${o.qty}" placeholder="الكمية المتاحة" style="padding:12px;border:1.5px solid var(--line);border-radius:12px"><button class="btn btn-primary" onclick="closeSheet();toast('تم حفظ التعديلات — سيُحدّث السعر في الكتالوج')">حفظ التعديلات</button></div>`));}
  else if(a==='reconfirm'){toast('🔄 تم تأكيد المخزون — العرض ساري 72 ساعة قادمة');}
  else if(a==='del-offer'){const o=SUPPLIER_OFFERS.find(x=>x.id===id);SUPPLIER_OFFERS.splice(SUPPLIER_OFFERS.indexOf(o),1);render();toast('🗑️ تم حذف العرض','warn');}
  else if(a==='upload-excel'){toast('📊 جارٍ رفع ملف الأسعار — تُحدَّث الأصناف دفعة واحدة بعد التحقق');}
}
function addToCart(pid,sid,qty){
  const p=productById(pid);
  /* 📦 MOQ ومضاعفات العبوة — لا تُقبل كمية غير قابلة للتنفيذ (P1) */
  if(p&&p.moq){
    const step=p.packStep||p.moq, target=((state.cart.find(c=>c.productId===pid&&c.supplierId===sid)?.qty)||0)+qty;
    const fixed=Math.max(p.moq,Math.ceil(target/step)*step);
    if(fixed!==target)toast('📦 '+p.name.split(' ').slice(0,3).join(' ')+': حد أدنى '+p.moq+' قطعة ومضاعفات '+step+' — ضُبطت الكمية على '+fixed,'warn');
    qty=fixed-((state.cart.find(c=>c.productId===pid&&c.supplierId===sid)?.qty)||0);
  }
  const ex=state.cart.find(c=>c.productId===pid&&c.supplierId===sid);
  if(ex)ex.qty+=qty;else state.cart.push({productId:pid,supplierId:sid,qty});
  updateCartFab();
}
/* ═══════════ CHECKOUT — تجميع احتياج واحد + أمر شراء فرعي لكل مورد ═══════════ */
function checkout(){
  if(!requirePerm('cart.edit','إرسال طلب الشراء يحتاج دور مشتريات مخوّل'))return;
  if(!state.cart.length){toast('السلة فارغة','warn');return;}
  const ship=shippingOptions().find(s=>s.id===state.shipChoice)||shippingOptions()[0];
  const services=[];
  if(state.attachments.tech)services.push('فني تركيب متزامن');
  if(state.attachments.consult)services.push('استشاري جودة');
  const inv=invoiceCalc(ship.cost);
  const groupId='PR-'+Date.now().toString().slice(-6);
  const pickupOnly=state.shipChoice==='pickup';
  const ships=shippingOptions();
  const shipShare=ships.length?ship.cost/uniqueSupplierCount():0;
  const bySupplier={};
  state.cart.forEach(i=>{const p=productById(i.productId),su=supplierOf(p,i.supplierId);(bySupplier[su.name]=bySupplier[su.name]||{su,items:[]}).items.push({...i,p});});
  const created=[];
  Object.values(bySupplier).forEach((g,idx)=>{
    const sub=g.items.reduce((a,i)=>a+lineNet(i),0);
    const svcShare=cartServices()/Object.keys(bySupplier).length;
    const vat=(sub+svcShare)*VAT;
    const wh=sub*0.01+(state.attachments.tech?SERVICE_FEE.tech*0.03/Object.keys(bySupplier).length:0)+(state.attachments.consult?SERVICE_FEE.consult*0.05/Object.keys(bySupplier).length:0);
    const po={id:'PO-'+(++ORDER_SEQ)+'-'+(idx+1),groupId,
      title:'أمر شراء — '+g.su.name,
      total:Math.round(sub+svcShare+vat-wh+shipShare),
      status:'صادر للمورد',step:0,steps:['صادر للمورد','قبول المورد وحجز المخزون','تجهيز','شحن','استلام وبوابة','فحص وقبول فني'],
      meta:'طلب تجميعي '+groupId+' • '+g.items.length+' بنود • دفع آجل 30 يومًا بعد موافقة ائتمانية',
      date:'الآن',buyerOrg:myOrg(),sellerOrg:g.su.name,
      lines:g.items.map(i=>({productId:i.productId,productName:i.p.name,part:i.p.part,qty:i.qty,unit:i.p.unit,unitPrice:Math.round(priceFor(i.p,i.supplierId,i.qty)/((supplierOf(i.p,i.supplierId)||{}).vat?1+VAT:1)*100)/100,vatIncl:!!(supplierOf(i.p,i.supplierId)||{}).vat})),
      items:g.items.map(i=>i.p.name.split(' ').slice(0,3).join(' ')+' ×'+i.qty).concat(idx===0?services:[]),
      invoice:{sub,svc:svcShare,vat,vIncl:0,whTots:{goods:sub*0.01},wh,ship:Math.round(shipShare),total:Math.round(sub+svcShare+vat-wh+shipShare)},
      shipMode:state.shipChoice,otp:null,forTypes:['توريدات','شحن'],assignedTo:g.su.name};
    const APPROVAL_LIMIT=50000;
    if(po.total>APPROVAL_LIMIT){po.pendingApproval=true;po.status='بانتظار اعتماد الميزانية';}
    DB.orders.unshift(po);created.push(po);
  });
  /* 🚚 طلب الشحن يُنشأ فقط عند وجود بضاعة ومسار نقل فعلي — لا مع الاستلام الذاتي */
  if(!pickupOnly){
    pushShippingLead(created.map(o=>o.id).join(','),'طلب تجميعي '+groupId+' — '+created.length+' أوامر شراء',created.flatMap(o=>o.items));
    /* ربط دورة النقل بأوامر الشراء نفسها — ليقفل الإثبات الرحلة عند الاستلام */
    DB.shipLinks=DB.shipLinks||{};
    DB.shipLinks[groupId]=created.map(o=>o.id);
  }
  created.filter(o=>!o.pendingApproval).forEach(o=>notify('supplier:توريدات','📦',`أمر شراء جديد ${o.id}`,'من '+myOrg()+' — '+o.items.slice(0,2).join(' + '),'order:'+o.id,o.sellerOrg));
  if(state.shipChoice!=='pickup')notify('supplier:شحن','🚚','طلب شحن جديد — '+groupId,'باقة جاهزة للشحن ('+created.length+' أوامر) — سعّر قبل التحميل','leads');
  notify('factory','✅','تم إصدار أوامر الشراء',groupId+' — '+created.length+' أمر شراء ('+Object.keys(bySupplier).length+' موردين)','orders');
  DB.audit=DB.audit||[];DB.audit.push({at:Date.now(),by:myOrg(),role:myRoleKey(),action:'checkout',group:groupId,orders:created.map(o=>o.id)});
  saveDB();
  state.cart=[];state.shipChoice='consolidated';state.attachments={tech:false,consult:false};
  const pend=created.filter(o=>o.pendingApproval).length;
  toast('✅ '+groupId+' — أُصدر '+created.length+' أمر شراء'+(pickupOnly?' • استلام ذاتي دون طلب نقل':'')+(pend?' • '+pend+' بانتظار اعتماد الميزانية':''),'ok');
  go('orders');
}

/* ═══════════ AUTH (login / register) ═══════════ */
/* حسابات جاهزة للدخول السريع (بيئة العرض) */
const DEMO_ACCOUNTS=[
  // 🏭 مصانع (مشتري) — 3
  {t:'مصنع (مشتري)',name:'م. أحمد الشريف',co:'مصنع الدلتا للصناعات الغذائية',phone:'01000000001',pass:'123456',role:'factory',title:'مدير المشتريات'},
  {t:'مصنع (مشتري)',name:'م. سارة محمود',co:'مصنع الدلتا للصناعات الغذائية',phone:'01000000002',pass:'123456',role:'factory',title:'موظفة مشتريات — حساب فرعي'},
  {t:'مصنع (مشتري)',name:'م. هشام فؤاد',co:'مصنع النور للبتروكيماويات',phone:'01000000003',pass:'123456',role:'factory',title:'مدير عام'},
  // 📦 شركات توريدات — 3
  {t:'شركة توريدات',name:'م. كريم سامي',co:'اتيكو للتجارة الصناعية',phone:'01000000004',pass:'123456',role:'supplier',title:'مدير مبيعات'},
  {t:'شركة توريدات',name:'م. لينا عادل',co:'اتيكو للتجارة الصناعية',phone:'01000000005',pass:'123456',role:'supplier',title:'مهندسة عروض — حساب فرعي'},
  {t:'شركة توريدات',name:'م. عمر فاروق',co:'النيل لتوريدات المصانع',phone:'01000000006',pass:'123456',role:'supplier',title:'مدير فرع'},
  // 🔧 شركات تركيبات وصيانة — 3
  {t:'شركة تركيبات وصيانة',name:'م. رامي شريف',co:'نبض للصيانة الصناعية',phone:'01000000007',pass:'123456',role:'supplier',title:'مدير عمليات'},
  {t:'شركة تركيبات وصيانة',name:'م. دينا حسن',co:'نبض للصيانة الصناعية',phone:'01000000008',pass:'123456',role:'supplier',title:'منسقة فنيين — حساب فرعي'},
  {t:'شركة تركيبات وصيانة',name:'م. أيمن رضا',co:'تك خير للحلول الصناعية',phone:'01000000009',pass:'123456',role:'supplier',title:'مدير فني'},
  // 🧑‍🔧 أفراد أحرار — 3
  {t:'فردي حر',name:'م. وليد مراد',co:'فني مستقل',phone:'01000000010',pass:'123456',role:'supplier',title:'فني صيانة ميداني'},
  {t:'فردي حر',name:'م. منى عادل',co:'مهندسة استشارية مستقلة',phone:'01000000011',pass:'123456',role:'supplier',title:'مهندسة جودة'},
  {t:'شركة شحن ولوجستكس',name:'أ/ محمد سند',co:'خدمة توصيل سريعة',phone:'01000000012',pass:'123456',role:'supplier',title:'دليفري — توصيل نفس اليوم'},
  // 🚚 شركات شحن ولوجستكس — 3
  {t:'شركة شحن ولوجستكس',name:'م. عادل فتحي',co:'فاست لاين للنقل',phone:'01000000013',pass:'123456',role:'supplier',title:'مدير لوجستكس'},
  {t:'شركة شحن ولوجستكس',name:'م. هبة كمال',co:'فاست لاين للنقل',phone:'01000000014',pass:'123456',role:'supplier',title:'منسقة أسطول — حساب فرعي'},
  {t:'شركة شحن ولوجستكس',name:'م. ياسر ناصر',co:'ترانس مينا للشحن',phone:'01000000015',pass:'123456',role:'supplier',title:'مدير عمليات'},
  // منافسون — لتعدد العروض على الطلب نفسه
  {t:'شركة توريدات',name:'م. خالد سليم',co:'مصر لتوريدات المصانع',phone:'01000000016',pass:'123456',role:'supplier',title:'مدير مبيعات'},
  {t:'شركة توريدات',name:'م. نورهان علي',co:'الشرقية للكيماويات الغذائية',phone:'01000000017',pass:'123456',role:'supplier',title:'مديرة حسابات'},
  {t:'شركة تركيبات وصيانة',name:'م. وائل حمدي',co:'تك خير للحلول الصناعية',phone:'01000000018',pass:'123456',role:'supplier',title:'مدير فني'},
  {t:'شركة تركيبات وصيانة',name:'م. إيمان سالم',co:'رواد الصيانة المتقدمة',phone:'01000000019',pass:'123456',role:'supplier',title:'منسقة مشاريع'},
  {t:'فردي حر',name:'م. أحمد محمود',co:'فني مستقل — كهرباء وتحكم',phone:'01000000020',pass:'123456',role:'supplier',title:'فني ميداني'},
  {t:'فردي حر',name:'م. سارة علي',co:'مهندسة جودة مستقلة',phone:'01000000021',pass:'123456',role:'supplier',title:'مهندسة استشارية'},
  {t:'شركة شحن ولوجستكس',name:'م. طارق عادل',co:'ماستر لوجستكس',phone:'01000000022',pass:'123456',role:'supplier',title:'مدير عمليات'},
  {t:'شركة شحن ولوجستكس',name:'م. رنا سمير',co:'نيل إكسبريس للشحن',phone:'01000000023',pass:'123456',role:'supplier',title:'مديرة أسطول'},
];
/* 📍 عنوان كل حساب على الخريطة (lat/lon) */
const DEMO_ADDR={
  '01000000001':{label:'العاشر من رمضان — المنطقة الصناعية 3',lat:30.305,lon:31.72},
  '01000000002':{label:'العاشر من رمضان — المنطقة الصناعية 3',lat:30.305,lon:31.72},
  '01000000003':{label:'٦ أكتوبر — المنطقة الصناعية الثالثة',lat:29.945,lon:30.95},
  '01000000004':{label:'العاشر من رمضان — شارع النصر',lat:30.29,lon:31.71},
  '01000000005':{label:'العاشر من رمضان — شارع النصر',lat:30.29,lon:31.71},
  '01000000006':{label:'القاهرة — المعادي، شارع عبدالعزيز آل سعود',lat:29.96,lon:31.36},
  '01000000007':{label:'٦ أكتوبر — المنطقة الصناعية الثانية',lat:29.94,lon:30.92},
  '01000000008':{label:'٦ أكتوبر — المنطقة الصناعية الثانية',lat:29.94,lon:30.92},
  '01000000009':{label:'العابور — المنطقة الصناعية',lat:30.19,lon:31.42},
  '01000000010':{label:'القاهرة الجديدة — التجمع الخامس',lat:30.03,lon:31.47},
  '01000000011':{label:'المهندسين — شارع جامعة الدول',lat:30.11,lon:31.35},
  '01000000012':{label:'مدينة نصر — المنطقة الأولى',lat:30.06,lon:31.33},
  '01000000013':{label:'السخنة — المنطقة الصناعية',lat:29.75,lon:32.25},
  '01000000014':{label:'السخنة — المنطقة الصناعية',lat:29.75,lon:32.25},
  '01000000015':{label:'بورسعيد — المنطقة الصناعية',lat:31.26,lon:32.30},
  '01000000016':{label:'العاشر من رمضان — المنطقة الصناعية 1',lat:30.31,lon:31.70},
  '01000000017':{label:'العاشر من رمضان — المنطقة الصناعية 2',lat:30.30,lon:31.72},
  '01000000018':{label:'٦ أكتوبر — المنطقة الصناعية الأولى',lat:29.95,lon:30.94},
  '01000000019':{label:'٦ أكتوبر — المنطقة الصناعية الثانية',lat:29.94,lon:30.92},
  '01000000020':{label:'التجمع الخامس — شارع التسعين',lat:30.02,lon:31.46},
  '01000000021':{label:'المعادي — شارع 9',lat:29.96,lon:31.34},
  '01000000022':{label:'السخنة — المنطقة الصناعية',lat:29.75,lon:32.25},
  '01000000023':{label:'العاشر من رمضان — المنطقة الصناعية 4',lat:30.29,lon:31.71},
};
let authMode='login',authRole='factory';
try{const r=localStorage.getItem('ix_role');if(r==='factory'||r==='supplier')authRole=r;}catch(e){}
function openAuth(role){
  if(role)authRole=role;
  authMode='login';
  const en=state.lang==='en';
  document.querySelectorAll('.auth-tab').forEach(b=>{
    b.textContent=b.dataset.at==='login'?tr('login'):tr('register');
    b.classList.toggle('active',b.dataset.at==='login');
  });
  const sub=document.querySelector('.auth-sub');if(sub)sub.textContent=en?'B2B Industrial Marketplace — Egypt':'السوق الصناعي المتكامل — جمهورية مصر العربية';
  const foot=document.querySelector('.auth-foot');if(foot)foot.innerHTML=en?'By continuing you agree to the <u>Terms</u> & <u>Privacy Policy</u>':'بالمتابعة أنت توافق على <u>شروط الاستخدام</u> و<u>سياسة الخصوصية</u>';
  const demo=document.querySelector('#authDemo');if(demo)demo.textContent=tr('demoQuick');
  renderAuthForm();
  $('#auth').classList.remove('hidden');
}
function renderAuthForm(){
  const box=$('#authForm');
  const fld=(id,label,type='text',extra='')=>`<div class="auth-field"><label>${label}</label><input id="${id}" type="${type}" ${extra} autocomplete="off"></div>`;
  const passFld=(id,label)=>`<div class="auth-field"><label>${label}</label><div class="auth-pass"><input id="${id}" type="password"><button type="button" class="auth-eye" data-eye="${id}">👁</button></div></div>`;
  box.innerHTML=`
    <div class="auth-err" id="authErr"></div>
    ${authMode==='login'?`
      ${fld('auId',tr('email')+' / '+tr('phone'),'text','placeholder="01xxxxxxxxx أو name@company.com" autocomplete="username"')}
      ${passFld('auPass',tr('password'))}
      <button type="button" class="auth-forgot" id="authForgot">${tr('forgot')}</button>
      <div class="auth-field" style="margin-top:4px"><label>${tr('demoAccounts')}</label>
        <select id="auDemoAcc" class="auth-select">
          <option value="">— اختر حساباً للدخول —</option>
          ${['مصنع (مشتري)','شركة توريدات','شركة تركيبات وصيانة','فردي حر','شركة شحن ولوجستكس'].map(g=>`
            <optgroup label="${g}">
              ${DEMO_ACCOUNTS.map((a,i)=>a.t===g?`<option value="${i}">${a.name} — ${a.co} (${a.title})</option>`:'').join('')}
            </optgroup>`).join('')}
        </select>
      </div>
      <button class="btn btn-primary" id="authSubmit" style="width:100%">${tr('signInTitle')} ←</button>
    `:`
      <div class="auth-field"><label>نوع الحساب <small class="auth-hint-inline">إلزامي</small></label>
        <select id="auType" class="auth-select">
          <option value="مصنع (مشتري)">🏭 مصنع (مشتري)</option>
          <option value="شركة توريدات">📦 شركة توريدات — قطع غيار • مستلزمات إنتاج • معدات</option>
          <option value="شركة تركيبات وصيانة">🔧 شركة تركيبات وصيانة</option>
          <option value="فردي حر">🧑‍🔧 فردي حر — فني • مهندس • دليفري</option>
          <option value="شركة شحن ولوجستكس">🚚 شركة شحن ولوجستكس</option>
        </select>
      </div>
      ${fld('auName','الاسم الكامل <small class="auth-hint-inline">— الممثل الرسمي للجهة</small> <span class="auth-req">*</span>','text','placeholder="الاسم الثلاثي" autocomplete="name"')}
      ${fld('auCompany','اسم الشركة / الجهة <small class="auth-hint-inline">— الاسم الرسمي المسجل</small> <span class="auth-req">*</span>','text','placeholder="مثال: مصنع الدلتا"')}
      ${fld('auPhone','رقم الهاتف <small class="auth-hint-inline">— لإرسال العروض على واتساب</small> <span class="auth-req">*</span>','tel','dir="ltr" inputmode="tel" placeholder="01xxxxxxxxx" autocomplete="tel"')}
      ${fld('auEmail','البريد الإلكتروني <small class="auth-hint-inline">— اختياري</small>','email','dir="ltr" placeholder="name@company.com" autocomplete="email"')}
      ${passFld('auPass','كلمة المرور (6 أحرف على الأقل) <span class="auth-req">*</span>')}
      ${passFld('auPass2','تأكيد كلمة المرور <span class="auth-req">*</span>')}
      ${fld('auTax','الرقم الضريبي / السجل التجاري <small class="auth-hint-inline">— اختياري • يمنح حسابك موثوقية أعلى</small>','text','dir="ltr" placeholder="100-234-567"')}
      <div class="auth-field"><label>📍 عنوان الشركة على الخريطة <small class="auth-hint-inline">— يحدد زمن الوصول وتكلفة التوصيل</small></label>
        <div style="display:flex;gap:8px">
          <input id="auAddr" type="text" placeholder="مثال: العاشر من رمضان، المنطقة الصناعية" style="flex:1">
          <button type="button" class="btn btn-ghost btn-sm" id="auGeo" style="white-space:nowrap;flex-shrink:0">📍 حدد</button>
        </div>
        <div id="auMap"></div>
      </div>
      <button class="btn btn-primary" id="authSubmit" style="width:100%">${tr('createAccount')} ←</button>
    `}`;
  box.querySelectorAll('[data-eye]').forEach(b=>b.onclick=()=>{
    const i=$('#'+b.dataset.eye);i.type=i.type==='password'?'text':'password';b.textContent=i.type==='password'?'👁':'🙈';
  });
  const forgot=$('#authForgot');if(forgot)forgot.onclick=()=>toast('📩 تم إرسال رابط الاستعادة على واتسابك المسجل');
  const demoSel=$('#auDemoAcc');
  if(demoSel)demoSel.onchange=e=>{const a=DEMO_ACCOUNTS[+e.target.value];if(a){$('#auId').value=a.phone;$('#auPass').value=a.pass;toast('👤 تم تعبئة بيانات «'+a.name+'» — اضغط دخول','ok');}};
  $('#authSubmit').onclick=submitAuth;
  box.querySelectorAll('input').forEach(i=>i.addEventListener('keydown',e=>{if(e.key==='Enter')submitAuth();}));
  const geo=$('#auGeo');
  if(geo)geo.onclick=()=>openMapPick();
  const addrIn=$('#auAddr');
  if(addrIn)addrIn.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();searchAddress(addrIn.value.trim());}});
}
async function searchAddress(q){
  if(!q){err2('اكتب العنوان أولاً');return;}
  err2('');$('#auMap').innerHTML='<div style="font-size:11px;color:#9DB8D9;margin-top:8px">🔎 جاري البحث…</div>';
  let found=null;
  try{
    const ctl=new AbortController();setTimeout(()=>ctl.abort(),9000);
    const r=await fetch('https://nominatim.openstreetmap.org/search?format=json&limit=1&accept-language=ar&countrycodes=eg&q='+encodeURIComponent(q),{signal:ctl.signal});
    const j=await r.json();
    if(j&&j.length)found={lat:+j[0].lat,lon:+j[0].lon,label:j[0].display_name};
  }catch(e){}
  if(!found){
    try{
      const ctl=new AbortController();setTimeout(()=>ctl.abort(),9000);
      const r=await fetch('https://photon.komoot.io/api/?limit=1&lang=ar&q='+encodeURIComponent(q),{signal:ctl.signal});
      const j=await r.json();
      const f=j.features&&j.features[0];
      if(f)found={lat:f.geometry.coordinates[1],lon:f.geometry.coordinates[0],label:(f.properties.name||'')+', '+(f.properties.city||f.properties.county||'')+', مصر'};
    }catch(e){}
  }
  if(!found){err2('لم يتم العثور على العنوان — جرّب صياغة أوضح');$('#auMap').innerHTML='';return;}
  showGeoResult(found.label,found.lat,found.lon);
}
function showGeoResult(label,lat,lon){
  state.regAddress={label,lat,lon};
  const est=geoEstimate(lat,lon);
  $('#auMap').innerHTML=`
    <img src="https://staticmap.openstreetmap.de/staticmap.php?center=${lat},${lon}&zoom=14&size=700x220&markers=${lat},${lon},red-pushpin" style="width:100%;border-radius:12px;border:1px solid rgba(255,255,255,.15);margin-top:8px;display:block" onerror="this.style.display='none'">
    <div style="font-size:10.5px;color:#86EFAC;font-weight:700;margin-top:6px">📍 ${esc(label.split(',').slice(0,3).join('،'))}</div>
    <div style="font-size:10px;color:#9DB8D9;margin-top:3px">🚚 المسافة التقريبية عن العاشر من رمضان: <b>${est.km} كم</b> • زمن وصول تقريبي <b>${est.eta}</b> • تكلفة توصيل تقديرية <b>${est.cost} ج.م</b></div>`;
  toast('📍 تم تحديد الموقع — '+est.km+' كم','ok');
}
/* ── interactive map picker ── */
let pickMap=null,pickMarker=null,pickLL=null;
function openMapPick(){
  $('#mapPick').classList.remove('hidden');
  if(typeof L==='undefined'){toast('⚠️ الخريطة لم تُحمّل — تحقق من الإنترنت');$('#mapPick').classList.add('hidden');return;}
  if(!pickMap){
    L.Icon.Default.mergeOptions({
      iconRetinaUrl:'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
      iconUrl:'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
      shadowUrl:'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png'});
    pickMap=L.map('mapEl').setView([30.05,31.2],6);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap'}).addTo(pickMap);
    pickMap.on('click',e=>{
      pickLL=e.latlng;
      if(pickMarker)pickMarker.setLatLng(e.latlng);else pickMarker=L.marker(e.latlng).addTo(pickMap);
      $('#mapPickOk').disabled=false;
      $('#mapPickInfo').innerHTML='📍 <b>'+e.latlng.lat.toFixed(5)+'</b> ، <b>'+e.latlng.lng.toFixed(5)+'</b> — اضغط «تأكيد الموقع»';
    });
  }
  setTimeout(()=>pickMap.invalidateSize(),250);
}
async function confirmPick(){
  if(!pickLL)return;
  const lat=pickLL.lat,lng=pickLL.lng;
  $('#mapPickOk').disabled=true;$('#mapPickOk').textContent='⏳ جاري تحديد العنوان...';
  let label='الموقع المحدد على الخريطة';
  try{
    const ctl=new AbortController();setTimeout(()=>ctl.abort(),8000);
    const r=await fetch('https://nominatim.openstreetmap.org/reverse?format=json&lat='+lat+'&lon='+lng+'&accept-language=ar',{signal:ctl.signal});
    const j=await r.json();
    if(j&&j.display_name)label=j.display_name;
  }catch(e){}
  $('#mapPick').classList.add('hidden');
  $('#mapPickOk').disabled=false;$('#mapPickOk').textContent='✓ تأكيد الموقع';
  const addr=$('#auAddr');if(addr)addr.value=label.split(',').slice(0,3).join('،');
  showGeoResult(label,lat,lng);
}
function err2(m){const ae=$('#authErr');if(ae){ae.textContent=m;ae.style.display=m?'block':'none';}}
function geoEstimate(lat,lon){
  const R=6371,la1=30.313*Math.PI/180,lo1=31.653*Math.PI/180,la2=lat*Math.PI/180,lo2=lon*Math.PI/180;
  const d=Math.acos(Math.sin(la1)*Math.sin(la2)+Math.cos(la1)*Math.cos(la2)*Math.cos(lo2-lo1))*R;
  const km=Math.round(d*10)/10;
  const mins=Math.max(10,Math.round(km/40*60));
  const eta=mins<60?mins+' دقيقة':Math.floor(mins/60)+' س '+(mins%60)+' د';
  const cost=km<15?50:km<40?120:km<80?250:km<150?400:600;
  return {km,eta,cost};
}
function submitAuth(){
  const err=m=>{const e=$('#authErr');e.textContent=m;e.style.display='block';};
  const val=id=>($('#'+id)?.value||'').trim();
  let demoAcc=null;
  if(authMode==='login'){
    if(!val('auId'))return err('أدخل رقم الهاتف أو البريد الإلكتروني');
    if(!val('auPass'))return err('أدخل كلمة المرور');
    demoAcc=DEMO_ACCOUNTS.find(a=>(a.phone===val('auId')||a.email===val('auId'))&&a.pass===val('auPass'));
    if(!demoAcc)return err('بيانات الدخول غير صحيحة — تحقق من رقم الهاتف وكلمة المرور، أو استخدم حساباً من القائمة');
    state.accountType=demoAcc.t;
    state.user={name:demoAcc.name,co:demoAcc.co,title:demoAcc.title,accountType:demoAcc.t};
    const ad=DEMO_ADDR[demoAcc.phone];
    if(ad){state.userAddress={label:ad.label,lat:ad.lat,lon:ad.lon};}
    try{localStorage.setItem('ix_atype',demoAcc.t);localStorage.setItem('ix_user',JSON.stringify(state.user));if(ad)localStorage.setItem('ix_addr',JSON.stringify(state.userAddress));}catch(e){}
    authRole=demoAcc.role;
  }else{
    if(!val('auName'))return err('أدخل الاسم الكامل');
    if(!val('auCompany'))return err('أدخل اسم الشركة / الجهة');
    if(!val('auPhone')||val('auPhone').length<10)return err('أدخل رقم هاتف صحيح (11 رقم)');
    const em=val('auEmail');
    if(em&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em))return err('البريد الإلكتروني غير صحيح');
    if(val('auPass').length<6)return err('كلمة المرور يجب أن تكون 6 أحرف على الأقل');
    if(val('auPass')!==val('auPass2'))return err('كلمتا المرور غير متطابقتين');
  }
  const btn=$('#authSubmit');btn.disabled=true;btn.textContent='⏳ جاري المعالجة...';
  setTimeout(()=>{
    const at=$('#auType')?.value;
    if(at){state.accountType=at;try{localStorage.setItem('ix_atype',at);}catch(e){}}
    if(authMode==='register'&&at)authRole=at==='مصنع (مشتري)'?'factory':'supplier';
    if(authMode==='register'&&state.regAddress){
      state.userAddress=state.regAddress;
      try{localStorage.setItem('ix_addr',JSON.stringify(state.regAddress));}catch(e){}
      state.regAddress=null;
    }
    state.role=authRole;
    try{localStorage.setItem('ix_role',authRole);}catch(e){}
    $('#auth').classList.add('hidden');$('#splash').classList.add('hidden');
    $('#shell').classList.remove('hidden');go('home');
    toast(authMode==='login'
      ?(authRole==='factory'?'🏭 مرحباً بعودتك — بوابة المصنع':'📦 مرحباً بعودتك — بوابة المورد')
      :(authRole==='factory'?'✅ تم إنشاء حساب المصنع — مرحباً بك في INDUSTRIX':'✅ تم إنشاء حساب المورد — مرحباً بك في INDUSTRIX'),'ok');
  },900);
}

/* ═══════════ BOOT ═══════════ */
try{
  const dm=localStorage.getItem('ix_demo');if(dm!==null)state.settings.demoMode=dm==='1';
  const d=localStorage.getItem('ix_dark');if(d!==null)state.settings.dark=d==='1';
  const l=localStorage.getItem('ix_lang');if(l==='en'||l==='ar')state.lang=l;
  const at=localStorage.getItem('ix_atype');if(at)state.accountType=at;
  try{const ad=localStorage.getItem('ix_addr');if(ad)state.userAddress=JSON.parse(ad);}catch(e){}
  try{const us=localStorage.getItem('ix_user');if(us)state.user=JSON.parse(us);}catch(e){}
  // استرجاع نوع الحساب من الجلسة
  if(!state.accountType&&state.user){
    const m=DEMO_ACCOUNTS.find(a=>a.name===state.user.name||a.co===state.user.co);
    if(m){state.accountType=m.t;try{localStorage.setItem('ix_atype',m.t);}catch(e){}}
  }
}catch(e){}
if(state.settings.dark)document.body.classList.add('dark');
document.documentElement.lang=state.lang==='ar'?'ar':'en';
document.documentElement.dir=state.lang==='ar'?'rtl':'ltr';
const brand=document.querySelector('.brand-mini');
if(brand){brand.style.cursor='pointer';brand.title='الرئيسية';brand.onclick=()=>{state.browseType=null;state.selectedProduct=null;go('home');};}
const toAuth=()=>{if($('#splash').classList.contains('hidden'))return;openAuth();};
$('#splash').addEventListener('click',toAuth);
setTimeout(toAuth,2400);
document.querySelectorAll('.auth-tab').forEach(b=>b.onclick=()=>{
  authMode=b.dataset.at;
  document.querySelectorAll('.auth-tab').forEach(x=>x.classList.toggle('active',x===b));
  renderAuthForm();
});
$('#mapPickClose').onclick=()=>$('#mapPick').classList.add('hidden');
$('#mapPickOk').onclick=confirmPick;
$('#authDemo').onclick=()=>{
  state.role=authRole||'factory';
  try{localStorage.setItem('ix_role',state.role);}catch(e){}
  $('#auth').classList.add('hidden');$('#splash').classList.add('hidden');
  $('#shell').classList.remove('hidden');go('home');
  toast('مرحباً بك — ' +(state.role==='factory'?'بوابة المصنع':'بوابة المورد'),'ok');
};
$('#cartFab').onclick=()=>go('cart');
// بحث محور «الماركة/رقم القطعة» — delegated input مع debounce
let axisTimer=null;
document.getElementById('view').addEventListener('input',e=>{
  if(e.target.id==='axisSearch'){
    clearTimeout(axisTimer);
    axisTimer=setTimeout(()=>{state.query=e.target.value;state.browseAxis='partno';render();const inp=document.getElementById('axisSearch');if(inp){inp.focus();inp.setSelectionRange(inp.value.length,inp.value.length);}},300);
  }
});
$('#notifBtn').onclick=sheetNotifications;
$('#avatarBtn').onclick=()=>go('profile');
document.querySelector('.scan-btn').onclick=sheetScan;
/* بحث عام — debounce 300ms + بحث في كل المسارات مع إظهار المسار في النتيجة */
let searchTimer=null;
document.querySelector('#globalSearch').addEventListener('input',e=>{
  clearTimeout(searchTimer);
  searchTimer=setTimeout(()=>{
    state.query=e.target.value;
    const q=state.query.trim();
    state.searchAll=q.length>2; // بحث شامل — لا نفرض track:'parts'
    if(state.view==='axes'&&state.browseAxis==='partno'){render();return;}
    if(state.view!=='catalog'&&q.length>2){state.view='catalog';render();}
    else if(state.view==='catalog')render();
  },300);
});
document.querySelector('#globalSearch').addEventListener('keydown',e=>{
  if(e.key==='Enter'&&state.query.trim()){state.searchAll=true;state.view='catalog';render();}
});
renderNav();

/* تهيئة الرحلات بعد تعريف دليل المندوبين */
seedTrips();
seedLinkedTrip();
ensureTripsForAwarded();
if(state.role)render();
