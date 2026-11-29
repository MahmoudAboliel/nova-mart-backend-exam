# Nova Mart Backend

واجهة خلفية لمتجر Nova Mart مبنية باستخدام Node.js وExpress وPostgreSQL.

![مخطط قاعدة بيانات Nova Mart](./nova_mart.drawio.png)

## المتطلبات

- Node.js بإصدار حديث يدعم ES Modules.
- PostgreSQL.
- npm.

## التثبيت

نزّل المشروع وافتح PowerShell في مجلده، ثم ثبّت الحزم:

```powershell
npm install
```

## إعداد PostgreSQL وملف البيئة

انسخ ملف الإعداد النموذجي إلى `.env`:

```powershell
Copy-Item .env.example .env
```

عدّل قيم `.env` لتتوافق مع إعدادات PostgreSQL على جهازك:

```env
PORT=4000
JWT_SECRET=ضع_هنا_مفتاحا_سريا_عشوائيا_وطويلا
JWT_EXPIRES_IN=7d

PG_HOST=localhost
PG_PORT=5432
PG_USER=postgres
PG_PASSWORD=كلمة_مرور_مستخدم_قاعدة_البيانات
PG_NAME=nova_mart
```

يمكن إنشاء مفتاح JWT عشوائي باستخدام Node.js:

```powershell
node -e "console.log(require('node:crypto').randomBytes(64).toString('hex'))"
```

لا تشارك ملف `.env` أو ترفع أسراره إلى Git.

## إنشاء قاعدة البيانات والجداول

نفّذ:

```powershell
npm run create:tables
```

يحاول السكربت إنشاء قاعدة البيانات المحددة في `PG_NAME` عند عدم وجودها، ثم ينفذ مخطط `db/schema.sql`. يجب أن يملك مستخدم PostgreSQL المحدد في `.env` صلاحية الاتصال بقاعدة `postgres` وإنشاء قاعدة بيانات. إذا أنشأت قاعدة البيانات يدويًا، تأكد من أن اسمها يطابق `PG_NAME`.

> إنشاء الجداول مخصص للتجهيز الأولي؛ المخطط لا يستخدم `IF NOT EXISTS` لأنواع وجداول قاعدة البيانات، لذلك لا تعِد تشغيل الأمر على قاعدة جرى تجهيزها مسبقًا.

## تحميل البيانات التجريبية

بعد إنشاء الجداول، حمّل البيانات:

```powershell
npm run seed
```

ينشئ السيدر بيانات تجريبية مترابطة، منها حسابات بائعين وعملاء ومتاجر ومنتجات وطلبات. كلمة مرور الحسابات الافتراضية هي `demo123`. غيّرها قبل التشغيل عبر إضافة هذا السطر إلى `.env`:

```env
SEED_PASSWORD=كلمة_مرور_تجريبية_خاصة_بك
```

السيدر يرفض العمل إذا كانت `NODE_ENV=production`. استخدم البيانات الافتراضية للتطوير والاختبار فقط.

## تشغيل الخادم

للتطوير مع إعادة التشغيل التلقائي:

```powershell
npm run dev
```

أو لتشغيل الخادم مباشرة:

```powershell
npm start
```

يعمل الخادم افتراضيًا على:

```text
http://localhost:4000
```

## مسارات أساسية

- تسجيل الدخول: `POST /api/auth/login`
- إنشاء طلب: `POST /api/orders`

يتطلب إنشاء الطلب تسجيل الدخول أولًا وإرسال الرمز في ترويسة `Authorization` بصيغة `Bearer <token>`، وإرسال ترويسة `Idempotency-Key` فريدة لكل طلب جديد.

مثال تسجيل الدخول:

```json
{
  "email": "customer1@nova-mart.test",
  "password": "demo123"
}
```

مثال إنشاء طلب:

```http
POST /api/orders
Authorization: Bearer <token>
Idempotency-Key: order-request-001
Content-Type: application/json
```

```json
{
  "store_id": 1,
  "shipping_id": 1,
  "currency": "SAR",
  "items": [
    {
      "variant_id": 1,
      "quantity": 1
    }
  ],
  "paymentProvider": "demo-provider"
}
```
