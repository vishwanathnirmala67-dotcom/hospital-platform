'use strict';
const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { query, tx } = require('../db');
const S = require('../schemas');
const { validate } = require('../middleware/validate');
const { authenticate, requireRole } = require('../middleware/auth');
const { HttpError } = require('../middleware/error');
const M = require('../services/metrics');

router.use(authenticate);

const cache = new Map(); // tiny TTL cache - dashboard is read-heavy, data changes slowly
const TTL_MS = 60 * 1000;

async function compute(hospitalId) {
  const hParams = hospitalId ? [hospitalId] : [];
  const hosp = (await query(`SELECT id, name, total_beds FROM hospitals ${hospitalId ? 'WHERE id=$1' : ''} ORDER BY id`, hParams)).rows;
  const adm = (await query(`SELECT hospital_id, patient_id, admit_date, discharge_date, status FROM admissions ${hospitalId ? 'WHERE hospital_id=$1' : ''}`, hParams)).rows;
  const today = new Date().toISOString().slice(0, 10);
  const totalBeds = hosp.reduce((s, h) => s + h.total_beds, 0);
  const occ = M.bedOccupancy(adm, totalBeds, today);
  const perHospital = hosp.map((h) => {
    const rows = adm.filter((a) => a.hospital_id === h.id);
    return { id: h.id, name: h.name, totalBeds: h.total_beds, avgLengthOfStay: M.averageLengthOfStay(rows), occupancy: M.bedOccupancy(rows, h.total_beds, today).rate, readmissionRate: M.readmissionRate30(rows).rate };
  });
  // Counts: global for the platform admin, limited to the hospital's own data for a hospital admin.
  const counts = hospitalId
    ? (await query(`SELECT (SELECT count(DISTINCT patient_id)::int FROM admissions WHERE hospital_id=$1) AS patients,
                           (SELECT count(*)::int FROM appointments a JOIN doctors d ON d.id=a.doctor_id WHERE d.hospital_id=$1 AND a.status='booked' AND a.starts_at >= now()) AS "upcomingAppointments",
                           (SELECT count(*)::int FROM prescriptions r JOIN doctors d ON d.id=r.doctor_id WHERE d.hospital_id=$1) AS prescriptions`, [hospitalId])).rows[0]
    : (await query(`SELECT (SELECT count(*)::int FROM patients) AS patients,
                           (SELECT count(*)::int FROM appointments WHERE status='booked' AND starts_at >= now()) AS "upcomingAppointments",
                           (SELECT count(*)::int FROM prescriptions) AS prescriptions`)).rows[0];
  const dq = (await query(`SELECT count(*) FILTER (WHERE status='missing_discharge')::int AS "missingDischarge",
                                  count(*) FILTER (WHERE diagnosis_code IS NULL)::int AS "unmappedDiagnosis" FROM admissions ${hospitalId ? 'WHERE hospital_id=$1' : ''}`, hParams)).rows[0];
  const topDx = (await query(`SELECT coalesce(diagnosis_code,'unmapped') AS code, max(diagnosis_text) AS label, count(*)::int AS n FROM admissions
                              ${hospitalId ? 'WHERE hospital_id=$1' : ''} GROUP BY 1 ORDER BY n DESC LIMIT 6`, hParams)).rows;
  return {
    asOf: today, scope: hospitalId ? 'hospital' : 'all',
    avgLengthOfStayDays: M.averageLengthOfStay(adm),
    bedOccupancy: occ,
    readmission30: M.readmissionRate30(adm),
    perHospital, counts, dataQuality: dq, topDiagnoses: topDx,
  };
}

// A hospital admin is pinned to their own hospital - whatever ?hospitalId= they send is ignored.
router.get('/dashboard', requireRole('admin', 'hospital_admin'), validate({ query: S.dashboardQuery }), async (req, res, next) => {
  try {
    const hospitalId = req.user.role === 'hospital_admin' ? req.user.hospitalId : req.query.hospitalId;
    if (req.user.role === 'hospital_admin' && !hospitalId) throw new HttpError(403, 'Your account is not linked to a hospital');
    const key = String(hospitalId || 'all');
    const hit = cache.get(key);
    if (hit && hit.exp > Date.now()) return res.json(hit.data);
    const data = await compute(hospitalId);
    cache.set(key, { exp: Date.now() + TTL_MS, data });
    res.json(data);
  } catch (e) { next(e); }
});

router.get('/hospitals', requireRole('admin', 'hospital_admin'), async (req, res, next) => {
  try {
    const own = req.user.role === 'hospital_admin';
    const { rows } = await query(`SELECT id, name, total_beds AS "totalBeds" FROM hospitals ${own ? 'WHERE id=$1' : ''} ORDER BY id`, own ? [req.user.hospitalId] : []);
    res.json({ data: rows });
  } catch (e) { next(e); }
});

router.post('/hospitals', requireRole('admin'), validate({ body: S.hospitalCreate }), async (req, res, next) => {
  try {
    const { rows } = await query('INSERT INTO hospitals (name, total_beds) VALUES ($1,$2) RETURNING id, name, total_beds AS "totalBeds"', [req.body.name, req.body.totalBeds]);
    cache.clear();
    res.status(201).json(rows[0]);
  } catch (e) { next(e); }
});

// Platform admin creates a login that is limited to one hospital.
router.post('/hospital-admins', requireRole('admin'), validate({ body: S.hospitalAdminCreate }), async (req, res, next) => {
  try {
    const b = req.body;
    const hash = await bcrypt.hash(b.password, 10);
    const out = await tx(async (c) => {
      const h = await c.query('SELECT id FROM hospitals WHERE id=$1', [b.hospitalId]);
      if (!h.rowCount) throw new HttpError(404, 'Hospital not found');
      const u = await c.query(`INSERT INTO users (email, password_hash, name, role, hospital_id) VALUES ($1,$2,$3,'hospital_admin',$4) RETURNING id, name, email, role, hospital_id AS "hospitalId"`, [b.email, hash, b.name, b.hospitalId]);
      return u.rows[0];
    });
    res.status(201).json(out);
  } catch (e) { next(e); }
});

router.get('/users', requireRole('admin'), async (req, res, next) => {
  try { res.json({ data: (await query('SELECT u.id, u.name, u.email, u.role, h.name AS hospital, u.created_at AS "createdAt" FROM users u LEFT JOIN hospitals h ON h.id=u.hospital_id ORDER BY u.id DESC LIMIT 200')).rows }); } catch (e) { next(e); }
});
module.exports = router;
