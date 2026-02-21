# Hướng dẫn Setup Server Node.js với ML Model

## 1. Cài đặt trên VPS

### Bước 1: Upload file model lên VPS
```bash
# Copy file stroke_model.pkl lên VPS
scp /Users/tandat/Downloads/stroke_model.pkl user@your-vps:/home/user/stroke-api/
```

### Bước 2: Cài đặt Python và dependencies
```bash
ssh user@your-vps
cd /home/user/stroke-api

# Cài Python packages
pip3 install flask flask-cors numpy scikit-learn xgboost imbalanced-learn
```

### Bước 3: Tạo Flask API (app.py)
```python
from flask import Flask, request, jsonify
from flask_cors import CORS
import pickle
import numpy as np

app = Flask(__name__)
CORS(app)

with open('stroke_model.pkl', 'rb') as f:
    model = pickle.load(f)

@app.route('/predict', methods=['POST'])
def predict():
    data = request.json
    features = np.array([[
        data['age'], 
        1 if data['hypertension'] else 0,
        1 if data['heart_disease'] else 0,
        data['avg_glucose_level'],
        data['bmi'],
        1 if data['gender'] == 'male' else 0,
        1 if data['gender'] == 'other' else 0,
        1 if data['residence_type'] == 'urban' else 0
    ]])
    
    prob = model.predict_proba(features)[0][1]
    risk_score = int(prob * 100)
    
    if risk_score < 30:
        risk = {"level": "low", "label": "Thấp", "color": "#4CAF50"}
    elif risk_score < 60:
        risk = {"level": "medium", "label": "Trung bình", "color": "#FFC107"}
    else:
        risk = {"level": "high", "label": "Cao", "color": "#FF0000"}
    
    return jsonify({"risk_score": risk_score, "risk": risk})

if __name__ == '__main__':
    app.run(host='0.0.0.0', port=5000)
```

### Bước 4: Chạy Flask server
```bash
# Chạy background với nohup
nohup python3 app.py > flask.log 2>&1 &
```

### Bước 5: Setup Node.js server (server.js)
```javascript
const express = require('express');
const axios = require('axios');
const admin = require('firebase-admin');

const app = express();
app.use(express.json());

// Init Firebase Admin
admin.initializeApp({
  credential: admin.credential.cert(require('./serviceAccountKey.json'))
});

const db = admin.firestore();

// API: Submit huyết áp hàng ngày
app.post('/api/blood-pressure', async (req, res) => {
  try {
    const { userId, systolic, diastolic, glucose, bmi, age, gender, hypertension, heartDisease, residenceType } = req.body;
    
    // Check đã chụp hôm nay chưa
    const today = new Date().toISOString().split('T')[0];
    const userDoc = await db.collection('users').doc(userId).get();
    const lastCheck = userDoc.data()?.lastBloodPressureCheck;
    
    if (lastCheck === today) {
      return res.json({ success: false, message: 'Hôm nay đã chụp rồi' });
    }
    
    // Gọi ML model
    const mlResponse = await axios.post('http://localhost:5000/predict', {
      age,
      hypertension,
      heart_disease: heartDisease,
      avg_glucose_level: glucose,
      bmi,
      gender,
      residence_type: residenceType
    });
    
    const { risk_score, risk } = mlResponse.data;
    
    // Lưu vào Firestore
    await db.collection('users').doc(userId).update({
      lastBloodPressureCheck: today,
      lastRiskScore: risk_score,
      lastRisk: risk
    });
    
    await db.collection('users').doc(userId).collection('blood_pressure_history').add({
      systolic,
      diastolic,
      glucose,
      risk_score,
      risk,
      timestamp: admin.firestore.FieldValue.serverTimestamp()
    });
    
    res.json({ success: true, risk_score, risk });
    
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Cron job: Check và push notification mỗi ngày 8h sáng
const cron = require('node-cron');
cron.schedule('0 8 * * *', async () => {
  const today = new Date().toISOString().split('T')[0];
  const users = await db.collection('users').where('role', '==', 'elder').get();
  
  users.forEach(async (doc) => {
    const user = doc.data();
    if (user.lastBloodPressureCheck !== today && user.fcmToken) {
      await admin.messaging().send({
        token: user.fcmToken,
        notification: {
          title: '📊 Nhắc nhở đo huyết áp',
          body: 'Hôm nay bạn chưa đo huyết áp. Hãy đo ngay nhé!'
        }
      });
    }
  });
});

app.listen(3000, () => console.log('Server running on port 3000'));
```

### Bước 6: Cài Node.js dependencies
```bash
npm init -y
npm install express axios firebase-admin node-cron
```

### Bước 7: Chạy Node.js server
```bash
# Chạy với PM2
npm install -g pm2
pm2 start server.js
pm2 save
pm2 startup
```

## 2. Tích hợp vào React Native App

Thêm vào `.env`:
```
EXPO_PUBLIC_API_URL=https://your-vps-ip:3000
```

Cập nhật HealthService.ts để gọi API thay vì mock data.
