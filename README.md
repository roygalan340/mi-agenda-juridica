# Mi Agenda Jurídica

Agenda jurídica personal y privada para abogados independientes: expedientes,
clientes, audiencias, plazos procesales, actuaciones, documentos, notas y
honorarios. SPA 100% cliente con Firebase (Auth + Firestore).

## Desarrollo

```bash
npm install
npm run dev        # http://localhost:3000
```

## Verificación y build web

```bash
npm run lint       # tsc --noEmit
npm run build      # genera dist/ para Cloudflare Pages
```

Despliegue en Cloudflare Pages: build command `npm run build`, output `dist`.

## App de escritorio (Windows)

```bash
npm run electron:dev   # build + abre la app en Electron
npm run dist:win       # genera release/*.exe (NSIS + portable)
```

La app se sirve localmente en `http://localhost` para que Firebase Auth,
WebAuthn y `crypto.subtle` funcionen en contexto seguro.

## Iconos

```bash
npm run icons          # regenera public/icons/* y build/icon.ico
```

## Modos de ingreso

- **Personal**: Google Sign-In + bloqueo con contraseña, huella (WebAuthn) y
  Google Authenticator (TOTP).
- **Llave QR temporal**: aprobada desde el celular vía Firebase
  (`tempSessions`). Requiere configurar la URL pública en Configuración.
- **Pase de reunión**: enlace `#pase=` cifrado AES-256-GCM, solo lectura,
  sin login ni Firestore.
