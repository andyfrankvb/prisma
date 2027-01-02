/**
 * App: Main router and layout
 * File: src/frontend/App.tsx
 */

import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { DialogoProvider } from './context/DialogoContext';

import { Login }              from './views/Login';
import { SeleccionModulo }    from './views/SeleccionModulo';
import { Dashboard_Oficial }  from './views/Dashboard_Oficial';
import { Dashboard_Gestion }  from './views/Dashboard_Gestion';
import { EscaneoPaquete }     from './views/EscaneoPaquete';
import { CambiarPassword }    from './views/CambiarPassword';
import { SeccionCorrespondencia } from './views/SeccionCorrespondencia';
import { Dashboard_Juridico } from './views/Dashboard_Juridico';
import { SeccionCatalogos }  from './views/SeccionCatalogos';
import { SeccionCorreos }    from './views/SeccionCorreos';
import { Dashboard_Director } from './views/Dashboard_Director';
import { Dashboard_SuperAdmin } from './views/Dashboard_SuperAdmin';
import { Dashboard_DirectorArea } from './views/Dashboard_DirectorArea';
import { Dashboard_Tramites }     from './views/Dashboard_Tramites';
import { Reportes_SATQ }          from './views/Reportes_SATQ';
import { SeleccionReporte }       from './views/SeleccionReporte';
import { Reportes_FRE }           from './views/Reportes_FRE';
import { Reportes_Actos }         from './views/Reportes_Actos';
import { Reportes_Productividad } from './views/Reportes_Productividad';
import { Reportes_ProgramasSociales } from './views/Reportes_ProgramasSociales';
import { CargaDatos }             from './views/CargaDatos';
import { CargaSubsidios }         from './views/CargaSubsidios';
import { ReportesSubsidios }      from './views/ReportesSubsidios';
import { Maquinas }               from './views/Maquinas';
import { Consultas }              from './views/Consultas';
import { VigilanciaConsultas }    from './views/VigilanciaConsultas';
import { Tickets }                from './views/Tickets';
import { VisorDocumentos }        from './views/VisorDocumentos';
import { BusquedaAcervo }         from './views/BusquedaAcervo';
import { BusquedaGestion }        from './views/BusquedaGestion';
import { FoliosOficios }          from './views/FoliosOficios';
import { ConsultaSatq }           from './views/ConsultaSatq';
import { ReportesEstadisticos }   from './views/ReportesEstadisticos';
import { CargaReportesEstadisticos } from './views/CargaReportesEstadisticos';
import { AppShell }           from './components/AppShell';

import { theme } from './theme';

// ── Protected route wrapper ──────────────────────────────────────────────────

const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, loading, debeCambiarPassword } = useAuth();

  if (loading) {
    return (
      <div
        style={{
          minHeight:       '100vh',
          display:         'flex',
          alignItems:      'center',
          justifyContent:  'center',
          backgroundColor: theme.colors.background,
          color:           theme.colors.textSecondary,
        }}
      >
        Cargando…
      </div>
    );
  }

  if (!user) return <Navigate to="/login" replace />;

  /**
   * Con una contraseña puesta por un tercero no se ve nada más.
   *
   * Va aquí, en la puerta de TODAS las rutas protegidas, y no como una ruta a la
   * que se redirige: así no hay dirección que teclear para saltárselo. El servidor
   * lo impone igual —responde 403 a cualquier otro endpoint—, pero sin esto la
   * persona vería el tablero vacío y un error tras otro sin entender por qué.
   */
  if (debeCambiarPassword) return <CambiarPassword forzado />;

  return <>{children}</>;
};

// ── Main App ─────────────────────────────────────────────────────────────────

function App() {
  return (
    <AuthProvider>
      <DialogoProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login />} />

          <Route path="/busqueda-acervo" element={
            <ProtectedRoute><AppShell><BusquedaAcervo /></AppShell></ProtectedRoute>
          } />

          <Route path="/carga-reportes-estadisticos" element={
            <ProtectedRoute><AppShell><CargaReportesEstadisticos /></AppShell></ProtectedRoute>
          } />

          <Route path="/reportes-estadisticos" element={
            <ProtectedRoute><AppShell><ReportesEstadisticos /></AppShell></ProtectedRoute>
          } />

          <Route path="/busqueda-gestion" element={
            <ProtectedRoute><AppShell><BusquedaGestion /></AppShell></ProtectedRoute>
          } />

          <Route path="/folios-oficios" element={
            <ProtectedRoute><AppShell><FoliosOficios /></AppShell></ProtectedRoute>
          } />

          <Route path="/consulta-satq" element={
            <ProtectedRoute><AppShell><ConsultaSatq /></AppShell></ProtectedRoute>
          } />

          <Route
            path="/seleccionar-modulo"
            element={
              <ProtectedRoute>
                <SeleccionModulo />
              </ProtectedRoute>
            }
          />

          {/* La ruta del QR. Va fuera de `ProtectedRoute` a propósito: se abre
              desde la cámara del teléfono y no debe pedir sesión. Tampoco lleva
              `AppShell` —encabezado, menú, campana—: quien la abre está de pie en
              un pasillo con una mano ocupada, y todo eso sobra. */}
          <Route path="/p/:token" element={<EscaneoPaquete />} />

          <Route
            path="/dashboard/oficial"
            element={
              <ProtectedRoute>
                <AppShell><Dashboard_Oficial /></AppShell>
              </ProtectedRoute>
            }
          />

          <Route
            path="/dashboard/gestion"
            element={
              <ProtectedRoute>
                <AppShell><Dashboard_Gestion /></AppShell>
              </ProtectedRoute>
            }
          />

          {/* Catálogos para quien tenga el módulo. Es la misma pantalla que usa
              el SuperAdmin y las mismas tablas: aquí solo cambia por dónde se
              entra, no qué se ve ni de dónde sale. */}
          <Route
            path="/correspondencia"
            element={
              <ProtectedRoute>
                <AppShell><SeccionCorrespondencia /></AppShell>
              </ProtectedRoute>
            }
          />

          <Route
            path="/catalogos"
            element={
              <ProtectedRoute>
                <AppShell><SeccionCatalogos /></AppShell>
              </ProtectedRoute>
            }
          />

          {/* Los correos son de cada persona, no de la institución: pantalla
              aparte y sin permiso de catálogos, porque quien registra oficios
              necesita los suyos aunque no administre nada más. */}
          <Route
            path="/mis-correos"
            element={
              <ProtectedRoute>
                <AppShell><SeccionCorreos /></AppShell>
              </ProtectedRoute>
            }
          />

          <Route
            path="/dashboard/juridico"
            element={
              <ProtectedRoute>
                <AppShell><Dashboard_Juridico /></AppShell>
              </ProtectedRoute>
            }
          />

          <Route
            path="/dashboard/director"
            element={
              <ProtectedRoute>
                <AppShell><Dashboard_Director /></AppShell>
              </ProtectedRoute>
            }
          />

          <Route
            path="/dashboard/reportes"
            element={
              <ProtectedRoute>
                <AppShell><SeleccionReporte /></AppShell>
              </ProtectedRoute>
            }
          />

          <Route
            path="/dashboard/reportes/conciliacion-ingresos"
            element={
              <ProtectedRoute>
                <AppShell><Reportes_SATQ /></AppShell>
              </ProtectedRoute>
            }
          />

          <Route
            path="/dashboard/reportes/fre"
            element={
              <ProtectedRoute>
                <AppShell><Reportes_FRE /></AppShell>
              </ProtectedRoute>
            }
          />

          <Route
            path="/dashboard/reportes/actos"
            element={
              <ProtectedRoute>
                <AppShell><Reportes_Actos /></AppShell>
              </ProtectedRoute>
            }
          />

          <Route
            path="/dashboard/reportes/productividad"
            element={
              <ProtectedRoute>
                <AppShell><Reportes_Productividad /></AppShell>
              </ProtectedRoute>
            }
          />

          <Route
            path="/dashboard/reportes/programas-sociales"
            element={
              <ProtectedRoute>
                <AppShell><Reportes_ProgramasSociales /></AppShell>
              </ProtectedRoute>
            }
          />

          {/* Ruta migrada desde SID (/maquinas) — catálogo operativo de
              máquinas por oficina registral. */}
          <Route
            path="/maquinas"
            element={
              <ProtectedRoute>
                <AppShell><Maquinas /></AppShell>
              </ProtectedRoute>
            }
          />

          {/* Ruta migrada desde SID (/consultas) — histórico de búsquedas de
              Consulta Pública SIQROO. */}
          <Route
            path="/consultas"
            element={
              <ProtectedRoute>
                <AppShell><Consultas /></AppShell>
              </ProtectedRoute>
            }
          />

          <Route
            path="/consultas/vigilancia"
            element={
              <ProtectedRoute>
                <AppShell><VigilanciaConsultas /></AppShell>
              </ProtectedRoute>
            }
          />

          {/* Ruta migrada desde SID (/tickets) — mesa de ayuda interna. */}
          <Route
            path="/tickets"
            element={
              <ProtectedRoute>
                <AppShell><Tickets /></AppShell>
              </ProtectedRoute>
            }
          />

          {/* Migrado vía Strangler Fig desde SID (visor de PDF) + VISAR
              (prototipo con zoom profundo, curaduría y transcripción IA). */}
          <Route
            path="/visor-documentos"
            element={
              <ProtectedRoute>
                <AppShell><VisorDocumentos /></AppShell>
              </ProtectedRoute>
            }
          />

          <Route
            path="/dashboard/carga-datos"
            element={
              <ProtectedRoute>
                <AppShell><CargaDatos /></AppShell>
              </ProtectedRoute>
            }
          />

          <Route path="/dashboard/carga-subsidios" element={
            <ProtectedRoute><AppShell><CargaSubsidios /></AppShell></ProtectedRoute>
          } />
          <Route path="/dashboard/reportes-subsidios" element={
            <ProtectedRoute><AppShell><ReportesSubsidios /></AppShell></ProtectedRoute>
          } />

          <Route
            path="/dashboard/superadmin"
            element={
              <ProtectedRoute>
                <AppShell><Dashboard_SuperAdmin /></AppShell>
              </ProtectedRoute>
            }
          />

          <Route
            path="/dashboard/director-area"
            element={
              <ProtectedRoute>
                <AppShell><Dashboard_DirectorArea /></AppShell>
              </ProtectedRoute>
            }
          />

          <Route
            path="/dashboard/tramites"
            element={
              <ProtectedRoute>
                <AppShell><Dashboard_Tramites /></AppShell>
              </ProtectedRoute>
            }
          />

          <Route
            path="/mi-contrasena"
            element={<ProtectedRoute><CambiarPassword /></ProtectedRoute>}
          />
          <Route path="/" element={<Navigate to="/seleccionar-modulo" replace />} />
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
      </BrowserRouter>
      </DialogoProvider>
    </AuthProvider>
  );
}

export default App;
