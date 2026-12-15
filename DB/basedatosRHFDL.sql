CREATE DATABASE IF NOT EXISTS fdl_Guatemala
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE fdl_Guatemala;

-- 1. CREACIÓN DE TABLAS
SET FOREIGN_KEY_CHECKS = 0;
DROP TABLE IF EXISTS recuperacion_password;
DROP TABLE IF EXISTS evidencias_ausencias;
DROP TABLE IF EXISTS firmas_solicitudes;
DROP TABLE IF EXISTS notificaciones_ausencias;
DROP TABLE IF EXISTS registro_vacaciones;
DROP TABLE IF EXISTS periodos_vacaciones;
DROP TABLE IF EXISTS usuario_roles;
DROP TABLE IF EXISTS usuarios;
DROP TABLE IF EXISTS empleados;
DROP TABLE IF EXISTS roles;
SET FOREIGN_KEY_CHECKS = 1;

CREATE TABLE roles (
    id INT AUTO_INCREMENT PRIMARY KEY,
    nombre VARCHAR(50) NOT NULL,
    descripcion TEXT
);

CREATE TABLE empleados (
    id INT AUTO_INCREMENT PRIMARY KEY,
    codigo_empleado VARCHAR(20) UNIQUE NOT NULL,
    nombre_completo VARCHAR(150) NOT NULL,
    puesto VARCHAR(100) NOT NULL,
    jefe_inmediato VARCHAR(150),
    correo varchar(150) null,
    lugar VARCHAR(100) NOT NULL,
    fecha_ingreso DATE NOT NULL,
    fecha_ingreso_prueba DATE,
    fecha_egreso DATE,
    estado VARCHAR(20) DEFAULT 'Activo'
);

CREATE TABLE usuarios (
    id INT AUTO_INCREMENT PRIMARY KEY,
    empleado_id INT NOT NULL,
    codigo_empleado VARCHAR(20) UNIQUE NOT NULL,
    nombre_empleados VARCHAR(100) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    rol_id INT,
    activo BOOLEAN DEFAULT TRUE,
    ultimo_acceso TIMESTAMP NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_usuarios_codigo_empleado
        FOREIGN KEY (codigo_empleado) REFERENCES empleados(codigo_empleado)
        ON DELETE CASCADE,
    CONSTRAINT fk_usuarios_rol
        FOREIGN KEY (rol_id) REFERENCES roles(id)
);

CREATE TABLE IF NOT EXISTS usuario_roles (
    usuario_id INT NOT NULL,
    rol_id INT NOT NULL,
    PRIMARY KEY (usuario_id, rol_id),
    CONSTRAINT fk_ur_usuario
        FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
        ON DELETE CASCADE,
    CONSTRAINT fk_ur_rol
        FOREIGN KEY (rol_id) REFERENCES roles(id)
        ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS recuperacion_password (
    id INT AUTO_INCREMENT PRIMARY KEY,
    usuario_id INT NOT NULL,
    codigo_empleado VARCHAR(20) NOT NULL,
    token VARCHAR(64) NOT NULL,
    expira_en DATETIME NOT NULL,
    usado TINYINT(1) NOT NULL DEFAULT 0,
    creado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_codigo_token (codigo_empleado, token, usado),
    CONSTRAINT fk_rec_pass_usuario
        FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
        ON DELETE CASCADE
);

CREATE TABLE periodos_vacaciones (
    id INT AUTO_INCREMENT PRIMARY KEY,
    empleado_id INT NOT NULL,
    fecha_inicio_periodo DATE NOT NULL,
    fecha_fin_periodo DATE NOT NULL,
    dias_disponibles DECIMAL(5,2) DEFAULT 0.00,
    CONSTRAINT fk_periodos_empleado
        FOREIGN KEY (empleado_id) REFERENCES empleados(id)
        ON DELETE CASCADE
);

CREATE TABLE registro_vacaciones (
    id INT AUTO_INCREMENT PRIMARY KEY,
    empleado_id INT NOT NULL,
    periodo_id INT NOT NULL,
    tipo_ausencia VARCHAR(60) NOT NULL DEFAULT 'Vacaciones',
    fecha_disfrute VARCHAR(50) NOT NULL,
    dias_tomados DECIMAL(4,2) NOT NULL,
    requiere_constancia TINYINT(1) NOT NULL DEFAULT 0,
    estado_constancia VARCHAR(100) DEFAULT 'No aplica',
    fecha_limite_evidencia DATE NULL,
    fecha_subida_evidencia DATETIME NULL,
    observaciones TEXT,
    CONSTRAINT fk_registro_empleado
        FOREIGN KEY (empleado_id) REFERENCES empleados(id)
        ON DELETE CASCADE,
    CONSTRAINT fk_registro_periodo
        FOREIGN KEY (periodo_id) REFERENCES periodos_vacaciones(id)
        ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS evidencias_ausencias (
    id INT AUTO_INCREMENT PRIMARY KEY,
    registro_vacacion_id INT NOT NULL,
    empleado_id INT NOT NULL,
    nombre_original VARCHAR(255) NOT NULL,
    ruta_archivo VARCHAR(500) NOT NULL,
    tipo_mime VARCHAR(100) NOT NULL,
    tamano_bytes INT UNSIGNED NOT NULL,
    subido_por_usuario_id INT NULL,
    observacion VARCHAR(255) NULL,
    creado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_evidencia_registro (registro_vacacion_id),
    INDEX idx_evidencia_empleado (empleado_id),
    CONSTRAINT fk_evidencia_registro
        FOREIGN KEY (registro_vacacion_id) REFERENCES registro_vacaciones(id)
        ON DELETE CASCADE,
    CONSTRAINT fk_evidencia_empleado
        FOREIGN KEY (empleado_id) REFERENCES empleados(id)
        ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS notificaciones_ausencias (
    id INT AUTO_INCREMENT PRIMARY KEY,
    solicitud_id INT NULL,
    codigo_solicitante VARCHAR(50) NOT NULL,
    nombre_solicitante VARCHAR(150) NOT NULL,
    sucursal VARCHAR(120) NULL,
    cargo VARCHAR(120) NULL,
    destinatario_tipo ENUM('jefe_inmediato', 'gestion_humana', 'gerente_general') NOT NULL,
    destinatario_nombre VARCHAR(150) NULL,
    destinatario_codigo VARCHAR(50) NULL,
    titulo VARCHAR(200) NOT NULL,
    mensaje TEXT NOT NULL,
    estado_aprobacion ENUM('pendiente', 'aprobado', 'rechazado') NOT NULL DEFAULT 'pendiente',
    leida TINYINT(1) NOT NULL DEFAULT 0,
    fecha_resolucion DATETIME NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_destinatario (destinatario_tipo, destinatario_codigo, estado_aprobacion),
    INDEX idx_solicitud (solicitud_id)
);

CREATE TABLE IF NOT EXISTS firmas_solicitudes (
    id INT AUTO_INCREMENT PRIMARY KEY,
    solicitud_id INT NOT NULL,
    tipo_solicitud VARCHAR(30) NOT NULL DEFAULT 'VACACIONES',
    rol_firmante ENUM('EMPLEADO', 'JEFE_INMEDIATO', 'GESTION_HUMANA') NOT NULL,
    firmante_referencia VARCHAR(120) NULL,
    firma_texto VARCHAR(255) NULL,
    firma_base64 LONGTEXT NULL,
    hash_documento CHAR(64) NOT NULL,
    firmada_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_solicitud_firma (solicitud_id, tipo_solicitud)
);

-- 2. LIMPIEZA SEGURA Y CONSULTA DE VERIFICACIÓN
SET SQL_SAFE_UPDATES = 0;
DELETE FROM recuperacion_password WHERE id > 0;
DELETE FROM evidencias_ausencias WHERE id > 0;
DELETE FROM firmas_solicitudes WHERE id > 0;
DELETE FROM notificaciones_ausencias WHERE id > 0;
SET SQL_SAFE_UPDATES = 1;

SELECT * FROM evidencias_ausencias ORDER BY id DESC LIMIT 20;