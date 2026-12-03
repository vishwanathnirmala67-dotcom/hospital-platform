import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../auth.jsx';

export default function Layout() {
  const { user, logout } = useAuth();
  const link = ({ isActive }) => (isActive ? 'active' : undefined);
  const isAdmin = user.role === 'admin';
  const isHospitalAdmin = user.role === 'hospital_admin';
  const label = isHospitalAdmin ? 'hospital admin' : user.role;
  return (
    <>
      <header className="topbar">
        <strong className="brand">+ MediCare</strong>
        <nav>
          {(isAdmin || isHospitalAdmin) && <NavLink to="/admin" className={link}>Dashboard</NavLink>}
          <NavLink to="/appointments" className={link}>Appointments</NavLink>
          {!isHospitalAdmin && <NavLink to="/prescriptions" className={link}>Prescriptions</NavLink>}
          {!isHospitalAdmin && <NavLink to="/patients" className={link}>{user.role === 'patient' ? 'My profile' : 'Patients'}</NavLink>}
          {(isAdmin || isHospitalAdmin) && <NavLink to="/doctors" className={link}>Doctors</NavLink>}
          {isAdmin && <NavLink to="/hospitals" className={link}>Hospitals</NavLink>}
        </nav>
        <span className="who">{user.name} <small className="pill">{label}</small>
          <button className="ghost" onClick={logout}>Sign out</button></span>
      </header>
      <main className="container"><Outlet /></main>
    </>
  );
}
