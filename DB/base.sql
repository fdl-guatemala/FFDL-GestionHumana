use fdl_Guatemala;

-- 2. INSERT INTO: ROLES
-- ============================================================================
INSERT INTO roles (id, nombre, descripcion) VALUES
(1, 'Administrador RRHH', 'Control total del sistema, empleados, usuarios y vacaciones'),
(2, 'Jefe Inmediato', 'Aprobación de solicitudes y consulta de reportes de equipo'),
(3, 'Colaborador', 'Consulta de historial personal y solicitud de vacaciones')
ON DUPLICATE KEY UPDATE
  nombre = VALUES(nombre),
  descripcion = VALUES(descripcion);

-- ============================================================================
-- 3. INSERT INTO: EMPLEADOS (38 Colaboradores oficiales a Octubre 2026)
-- ============================================================================
INSERT INTO empleados (id, codigo_empleado, nombre_completo, puesto, jefe_inmediato, correo, lugar, fecha_ingreso, fecha_ingreso_prueba, estado) VALUES
(1, '401', 'Gloria Esperanza del Carmen Zarazúa Sesam', 'Gerente General', 'Consejo', 'gerenciageneral@ffdldeguatemala.org', 'Oficinas Centrales', '2026-03-02', NULL, 'Activo'),
(2, '402', 'Joel Isaí Choy Camey', 'Auditor Interno', 'Consejo / Autoriza Lcda Gloria', 'auditoriainterna@ffdldeguatemala.org', 'Oficinas Centrales', '2026-04-27', NULL, 'Activo'),
(3, '403', 'Luis Fernando García Díaz', 'Jefe de Contabilidad', 'Gerson Abel Cruz Ruche' , 'jefecontabilidad@ffdldeguatemala.org', 'Oficinas Centrales', '2025-03-15', NULL, 'Activo'),
(4, '404', 'Iliana Siomara Salazar Galindo', 'Gerente de Gestión Humana', 'Gloria Esperanza del Carmen Zarazúa Sesam', 'gerenciagghh@ffdldeguatemala.org', 'Oficinas Centrales', '2025-07-15', NULL, 'Activo'),
(5, '405', 'Gerson Abel Cruz Ruche', 'Gerente de Administración y Finanzas', 'Gloria Esperanza del Carmen Zarazúa Sesam', 'gerenciaayf@ffdldeguatemala.org', 'Oficinas Centrales', '2025-08-06', NULL, 'Activo'),
(6, '406', 'Claudia Marivel Boror Ticún', 'Oficial de Gestión Humana', 'Iliana Siomara Salazar Galindo de Albízures', 'oficialgh@ffdldeguatemala.org', 'Oficinas Centrales', '2026-02-09', NULL, 'Activo'),
(7, '407', 'Rosa Andrea Pellecer', 'Oficial de Egresos y Activos', 'Gerson Abel Cruz Ruche', 'oficialegresosyactivos@ffdldeguatemala.org', 'Oficinas Centrales', '2024-03-02', NULL, 'Activo'),
(8, '408', 'Byron René de León Morales', 'Oficial de Ingresos y Compras', 'Gerson Abel Cruz Ruche', 'oficialingresosycompras@ffdldeguatemala.org', 'Oficinas Centrales', '2026-08-05', NULL, 'Activo'),
(9, '409', 'José Eligio Xinico Upún', 'Gerente de Negocios', 'Gloria Esperanza del Carmen Zarazúa Sesam', 'gerencianegocios@ffdldeguatemala.org', 'Sucursal Chimaltenango', '2021-08-01', '2021-06-23', 'Activo'),
(10, '410', 'Mario Mixrain Revolorio Rodas', 'Asesor Legal', 'Gloria Esperanza del Carmen Zarazúa Sesam', 'asesorialegal@ffdldeguatemala.org', 'Oficinas Centrales', '2023-01-02', '2018-05-16', 'Activo'),
(11, '411', 'Eva Maritza Gómez Osorio de Aroche', 'Jefe de Operaciones', 'Gloria Esperanza del Carmen Zarazúa Sesam', 'jefeoperaciones@ffdldeguatemala.org', 'Oficinas Centrales', '2016-10-01', NULL, 'Activo'),
(12, '412', 'Mildred Marilú Salazar Leal', 'Oficial de Operaciones', 'Eva Maritza Gómez Osorio de Aroche', 'oficialoperacionesOC@ffdldeguatemala.org', 'Oficinas Centrales', '2024-04-01', NULL, 'Activo'),
(13, '413', 'Samy Josue Ruiz Monzón', 'Oficial de Soporte Técnico', 'Gloria Esperanza del Carmen Zarazúa Sesam y Eva Maritza Gómez Osorio de Aroche', 'soportetecnico@ffdldeguatemala.org', 'Oficinas Centrales', '2024-11-04', NULL, 'Activo'),
(14, '414', 'María Fernanda Siquibache Hernandez', 'Oficial de Atención al Cliente', 'Gerson Abel Cruz Ruche', 'oficialatencionalclientegt@ffdldeguatemala.org', 'Oficinas Centrales', '2025-05-12', NULL, 'Activo'),
(15, '415', 'Carlos Xol Chub', 'Conserje', 'Gerson Abel Cruz Ruche', '', 'Oficinas Centrales', '2024-01-01', NULL, 'Activo'),
(16, '102', 'Marco Tulio Perez Garcia', 'Gerente de Sucursal', 'José Eligio Xinico Upún', 'gerenciaguate@ffdldeguatemala.org', 'Sucursal Chimaltenango', '2022-05-16', '2022-03-14', 'Activo'),
(17, '103', 'Yolanda Yohana Gómez Valle', 'Oficial de Atención al Cliente', 'Marco Tulio Perez Garcia', 'servicioalclientech@ffdldeguatemala.org', 'Sucursal Chimaltenango', '2021-09-20', '2021-07-19', 'Activo'),
(18, '104', 'Edith Irlanda Rosales Vásquez de Carranza', 'Conserje', 'Marco Tulio Perez Garcia', 'gerenciaguate@ffdldeguatemala.org', 'Sucursal Chimaltenango', '2025-09-16', NULL, 'Activo'),
(19, '201', 'Melgin Carol Barrios Mendoza', 'Gerente de Sucursal', 'José Eligio Xinico Upún', 'gerenciamazate@ffdldeguatemala.org', 'Sucursal Mazatenango', '2015-09-01', '2008-09-01', 'Activo'),
(20, '202', 'Rocío Raquel Reyes de León', 'Oficial de Atención al Cliente', 'Melgin Carol Barrios Mendoza', 'oficialatencionalclientemz@ffdldeguatemala.org', 'Sucursal Mazatenango', '2023-12-01', NULL, 'Activo'),
(21, '203', 'Verónica De La Cruz Ramos de Pérez', 'Conserje', 'Melgin Carol Barrios Mendoza', 'gerenciamazate@ffdldeguatemala.org', 'Sucursal Mazatenango', '2022-03-15', '2021-03-18', 'Activo'),
(22, '204', 'Helio Noelí Agustín González', 'Supervisor', 'José Eligio Xinico Upún', 'supervisormazate@ffdldeguatemala.org', 'Sucursal Mazatenango', '2015-09-01', NULL, 'Activo'),
(23, '205', 'Yulissa Magaly Hernández Bámac de de León', 'Oficial de Operaciones', 'Melgin Carol Barrios Mendoza', 'oficialoperacionesmz@ffdldeguatemala.org', 'Sucursal Mazatenango', '2023-02-01', '2019-11-14', 'Activo'),
(24, '301', 'Wilfredo Grande Enriquez', 'Gerente de Sucursal', 'José Eligio Xinico Upún', 'gerenciaxela@ffdldeguatemala.org', 'Sucursal Quetzaltenango', '2022-08-16', '2022-06-20', 'Activo'),
(25, '302', 'Ada Yesenia Sánchez López', 'Oficial de Atención al Cliente', 'Wilfredo Grande Enriquez', 'oficialatencionalclienteQTZ@ffdldeguatemala.org', 'Sucursal Quetzaltenango', '2024-11-05', NULL, 'Activo'),
(26, '303', 'Daniela Alejandra Sapón Macario', 'Conserje', 'Wilfredo Grande Enriquez', 'gerenciaxela@ffdldeguatemala.org', 'Sucursal Quetzaltenango', '2022-08-01', '2022-06-01', 'Activo'),
(27, '105', 'David Elel Morales', 'Oficial de Crédito', 'Marco Tulio Perez Garcia', 'cartera114ch@ffdldeguatemala.org', 'Sucursal Chimaltenango', '2021-10-11', '2021-08-09', 'Activo'),
(28, '106', 'Jennifer Lizbeth Patzán Ramirez', 'Oficial de Crédito', 'Marco Tulio Perez Garcia', 'cartera118ch@ffdldeguatemala.org', 'Sucursal Chimaltenango', '2024-04-01', NULL, 'Activo'),
(29, '107', 'Axel Adonías Tum Olcot', 'Oficial de Crédito', 'Marco Tulio Perez Garcia', 'cartera115ch@ffdldeguatemala.org', 'Sucursal Chimaltenango', '2026-05-04', NULL, 'Activo'),
(30, '108', 'Ervin Rossi Alemán Rivera', 'Oficial de Crédito', 'Marco Tulio Perez Garcia', 'cartera117ch@ffdldeguatemala.org', 'Sucursal Chimaltenango', '2026-10-19', NULL, 'Activo'),
(31, '206', 'Gamaliel Arístides Orozco García', 'Oficial de Crédito', 'Melgin Carol Barrios Mendoza', 'cartera04MZ@ffdldeguatemala.org', 'Sucursal Mazatenango', '2015-09-01', NULL, 'Activo'),
(32, '207', 'Carlos Miguel López Yax', 'Oficial de Crédito', 'Melgin Carol Barrios Mendoza', 'cartera05MZ@ffdldeguatemala.org', 'Sucursal Mazatenango', '2024-10-01', NULL, 'Activo'),
(33, '208', 'Romulo Geovanni Batz Xúm', 'Oficial de Crédito', 'Melgin Carol Barrios Mendoza', 'cartera01mz@ffdldeguatemala.org', 'Sucursal Mazatenango', '2024-11-25', NULL, 'Activo'),
(34, '209', 'Brandon Gabriel Gutierrez Flores', 'Oficial de Crédito', 'Melgin Carol Barrios Mendoza', 'cartera02mz@gmail.com', 'Sucursal Mazatenango', '2026-06-01', NULL, 'Activo'),
(35, '304', 'Osvin Evelio Galicia Sian', 'Oficial de Crédito', 'Wilfredo Grande Enriquez', 'cartera03qt@ffdldeguatemala.org', 'Sucursal Quetzaltenango', '2024-11-04', NULL, 'Activo'),
(36, '305', 'Kevin Fernando Perez Mijangos', 'Oficial de Crédito', 'Wilfredo Grande Enriquez', 'cartera04qt@ffdldeguatemala.org', 'Sucursal Quetzaltenango', '2026-05-26', NULL, 'Activo'),
(37, '306', 'Diego Manuel Castillo Soto', 'Oficial de Crédito', 'Wilfredo Grande Enriquez', 'cartera01qt@ffdldeguatemala.org', 'Sucursal Quetzaltenango', '2026-09-03', NULL, 'Activo'),
(38, '307', 'Elmer Roberto Chay Manzano', 'Oficial de Crédito', 'Wilfredo Grande Enriquez', 'cartera02qt@ffdldeguatemala.org', 'Sucursal Quetzaltenango', '2026-09-03', NULL, 'Activo')
ON DUPLICATE KEY UPDATE
  codigo_empleado = VALUES(codigo_empleado),
  nombre_completo = VALUES(nombre_completo),
  puesto = VALUES(puesto),
  jefe_inmediato = VALUES(jefe_inmediato),
  correo = VALUES(correo),
  lugar = VALUES(lugar),
  fecha_ingreso = VALUES(fecha_ingreso),
  fecha_ingreso_prueba = VALUES(fecha_ingreso_prueba),
  estado = VALUES(estado);
SELECT * FROM empleados;
-- ============================================================================
-- 4. INSERT INTO: USUARIOS (Acceso por codigo_empleado y contraseña)
-- ============================================================================
INSERT INTO usuarios (empleado_id, codigo_empleado, nombre_empleados, password_hash, rol_id, activo) VALUES
(1, '401', "Gloria Esperanza del Carmen Zarazúa Sesam", 'gloria2026', 1, TRUE),
(2, '402', "Joel Isaí Choy Camey", 'joel2026', 3, TRUE),
(3, '403', "Luis Fernando García Díaz",'luis2026', 2, TRUE),
(4, '404', "Iliana Siomara Salazar Galindo de Albízures", 'iliana2026', 1, TRUE),
(5, '405', "Gerson Abel Cruz Ruche", 'gerson2026', 2, TRUE),
(6, '406', "Claudia Marivel Boror Ticún", 'claudia2026', 3, TRUE),
(7, '407', "Rosa Andrea Pellecer", 'rosa2026', 3, TRUE),
(8, '408', "Byron René de León Morales", 'byron2026', 3, TRUE),
(9, '409', "José Eligio Xinico Upún", 'jose2026', 2, TRUE),
(10, '410', "Mario Mixrain Revolorio Rodas", 'mario2026', 3, TRUE),
(11, '411', "Eva Maritza Gómez Osorio de Aroche", 'eva2026', 1, TRUE),
(12, '412', "Mildred Marilú Salazar Leal", 'mildred2026', 3, TRUE),
(13, '413', "Samy Josue Ruiz Monzón", 'samy2026', 3, TRUE),
(14, '414', "María Fernanda Siquibache Hernandez", 'maria2026', 3, TRUE),
(15, '415', "Carlos Xol Chub", 'carlos2026', 3, TRUE),
(16, '102', "Marco Tulio Perez Garcia", 'marco2026', 2, TRUE),
(17, '103', "Yolanda Yohana Gómez Valle", 'yolanda2026', 3, TRUE),
(18, '104', "Edith Irlanda Rosales Vásquez de Carranza", 'edith2026', 3, TRUE),
(19, '201', "Melgin Carol Barrios Mendoza", 'melgin2026', 2, TRUE),
(20, '202', "Rocío Raquel Reyes de León", 'rocio2026', 3, TRUE),
(21, '203', "Verónica De La Cruz Ramos de Pérez", 'veronica2026', 3, TRUE),
(22, '204', "Helio Noelí Agustín González", 'helio2026', 2, TRUE),
(23, '205', "Yulissa Magaly Hernández Bámac de de León", 'yulissa2026', 3, TRUE),
(24, '301', "Wilfredo Grande Enriquez", 'wilfredo2026', 2, TRUE),
(25, '302', "Ada Yesenia Sánchez López", 'ada2026', 3, TRUE),
(26, '303', "Daniela Alejandra Sapón Macario", 'daniela2026', 3, TRUE),
(27, '105', "David Elel Morales", 'david2026', 3, TRUE),
(28, '106', "Jennifer Lizbeth Patzán Ramirez", 'jennifer2026', 3, TRUE),
(29, '107', "Axel Adonías Tum Olcot", 'axel2026', 3, TRUE),
(30, '108', "Ervin Rossi Alemán Rivera", 'ervin2026', 3, TRUE),
(31, '206', "Gamaliel Arístides Orozco García", 'gamaliel2026', 3, TRUE),
(32, '207', "Carlos Miguel López Yax", 'carlos2026', 3, TRUE),
(33, '208', "Romulo Geovanni Batz Xúm", 'romulo2026', 3, TRUE),
(34, '209', "Brandon Gabriel Gutierrez Flores", 'brandon2026', 3, TRUE),
(35, '304', "Osvin Evelio Galicia Sian", 'osvin2026', 3, TRUE),
(36, '305', "Kevin Fernando Perez Mijangos", 'kevin2026', 3, TRUE),
(37, '306', "Diego Manuel Castillo Soto", 'diego2026', 3, TRUE),
(38, '307', "Elmer Roberto Chay Manzano", 'elmer2026', 3, TRUE)
ON DUPLICATE KEY UPDATE
  empleado_id = VALUES(empleado_id),
  nombre_empleados = VALUES(nombre_empleados),
  password_hash = VALUES(password_hash),
  rol_id = VALUES(rol_id),
  activo = VALUES(activo);
SELECT * FROM usuarios;

-- usuarios_roles
INSERT IGNORE INTO usuario_roles (usuario_id, rol_id) VALUES
(1, 1), (1, 2), (1, 3),
(2, 1), (2, 3),
(3, 3),
(4, 1), (4, 2), (4, 3),
(5, 1), (5, 2), (5, 3),
(6, 1), (6, 3),
(7, 3),
(8, 3),
(9, 1), (9, 2), (9, 3),
(10, 3),
(11, 1), (11, 2), (11, 3),
(12, 3),
(13, 3),
(14, 3),
(15, 3),
(16, 1), (16, 2), (16, 3),
(17, 3),
(18, 3),
(19, 1), (19, 2), (19, 3),
(20, 3),
(21, 3),
(22, 3),
(23, 3),
(24, 1), (24, 2), (24, 3),
(25, 3),
(26, 3),
(27, 3),
(28, 3),
(29, 3),
(30, 3),
(31, 3),
(32, 3),
(33, 3),
(34, 3),
(35, 3),
(36, 3),
(37, 3),
(38, 3);

SELECT * FROM usuario_roles;