'use strict';
const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { query, tx } = require('../db');
const S = require('../schemas');
const { validate } = require('../middleware/validate');
const { authenticate, requireRole } = require('../middleware/auth');
const { HttpError } = require('../middleware/error');

router.use(authenticate);

// Patients, doctors and admins see every doctor (needed for booking); a hospital admin sees only their own hospital's.
router.get('/', async (req, res, next) => {
  try {
    const own = req.user.role === 'hospital_admin';
    const { rows } = await query(`SELECT d.id, d.name, d.specialization, d.hospital_id AS "hospitalId", h.name AS hospital
                                  FROM doctors d LEFT JOIN hospitals h ON h.id = d.hospital_id ${own ? 'WHERE d.hospital_id=$1' : ''} ORDER BY d.name`, own ? [req.user.hospitalId] : []);
    res.json({ data: rows });
  } catch (e) { next(e); }
});

/** Hospital admins may only touch doctors of their own hospital. */
async function assertCanManage(req, doctorId) {
  if (req.user.role === 'admin') return;
  const { rows } = await query('SELECT hospital_id FROM doctors WHERE id=$1', [doctorId]);
  if (!rows[0] || rows[0].hospital_id !== req.user.hospitalId) throw new HttpError(404, 'Doctor not found');
}

router.post('/', requireRole('admin', 'hospital_admin'), validate({ body: S.doctorCreate }), async (req, res, next) => {
  try {
    const b = req.body;
    if (req.user.role === 'hospital_admin') b.hospitalId = req.user.hospitalId; // forced - cannot add doctors elsewhere
    const hash = await bcrypt.hash(b.password, 10);
    const out = await tx(async (c) => {
      const d = await c.query('INSERT INTO doctors (name, specialization, hospital_id) VALUES ($1,$2,$3) RETURNING *', [b.name, b.specialization, b.hospitalId || null]);
      await c.query(`INSERT INTO users (email, password_hash, name, role, doctor_id) VALUES ($1,$2,$3,'doctor',$4)`, [b.email, hash, b.name, d.rows[0].id]);
      return d.rows[0];
    });
    res.status(201).json(out);
  } catch (e) { next(e); }
});

router.patch('/:id', requireRole('admin', 'hospital_admin'), validate({ params: S.idParam, body: S.doctorUpdate }), async (req, res, next) => {
  try {
    await assertCanManage(req, req.params.id);
    const b = req.body;
    if (req.user.role === 'hospital_admin') delete b.hospitalId; // cannot move a doctor to another hospital
    const { rows } = await query(
      `UPDATE doctors SET name=COALESCE($1,name), specialization=COALESCE($2,specialization), hospital_id=COALESCE($3,hospital_id) WHERE id=$4 RETURNING *`,
      [b.name ?? null, b.specialization ?? null, b.hospitalId ?? null, req.params.id]);
    if (!rows[0]) throw new HttpError(404, 'Doctor not found');
    res.json(rows[0]);
  } catch (e) { next(e); }
});

router.delete('/:id', requireRole('admin', 'hospital_admin'), validate({ params: S.idParam }), async (req, res, next) => {
  try {
    await assertCanManage(req, req.params.id);
    await tx(async (c) => {
      await c.query('DELETE FROM users WHERE doctor_id=$1', [req.params.id]);
      const r = await c.query('DELETE FROM doctors WHERE id=$1', [req.params.id]);
      if (!r.rowCount) throw new HttpError(404, 'Doctor not found');
    });
    res.status(204).end();
  } catch (e) { next(e); }
});
module.exports = router;
