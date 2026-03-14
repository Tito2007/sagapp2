const dotenv = require('dotenv');
const fs = require('fs');
const path = require('path');

const envLocalPath = path.resolve(process.cwd(), '.env.local');
const envPath = path.resolve(process.cwd(), '.env');

if (fs.existsSync(envLocalPath)) {
  dotenv.config({ path: envLocalPath, override: false });
}

if (fs.existsSync(envPath)) {
  dotenv.config({ path: envPath, override: false });
}

const axios = require('axios');

async function main() {
  const to = process.argv[2];
  if (!to) {
    console.error('Uso: npm run messaging:test -- +573001234567');
    process.exit(1);
  }

  const webhookUrl = process.env.REACT_APP_MESSAGING_WEBHOOK_URL || 'http://localhost:8787/api/messages/send';

  const payload = {
    to,
    subject: 'Prueba SIGE',
    message: 'Mensaje de prueba de SIGE + Twilio.',
    metadata: { event: 'manual_test' },
  };

  const response = await axios.post(webhookUrl, payload);
  console.log('Respuesta:', response.data);
}

main().catch((error) => {
  const data = error?.response?.data;
  if (data) {
    console.error('Error webhook:', data);
  } else {
    console.error('Error:', error.message || error);
  }
  process.exit(1);
});
