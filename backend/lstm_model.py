import numpy as np
import pandas as pd
from sklearn.preprocessing import MinMaxScaler
from sklearn.linear_model import LinearRegression
import warnings

# Try to import TensorFlow for the primary LSTM model
try:
    import tensorflow as tf
    from tensorflow.keras.models import Sequential
    from tensorflow.keras.layers import LSTM, Dense
    HAS_TF = True
except ImportError:
    HAS_TF = False
    print("Warning: TensorFlow not found. Falling back to Scikit-Learn Linear Regression for AI predictions.")

def prepare_data_lstm(prices, look_back=60):
    scaler = MinMaxScaler(feature_range=(0, 1))
    prices_array = np.array(prices).reshape(-1, 1)
    scaled_prices = scaler.fit_transform(prices_array)

    X, y = [], []
    for i in range(look_back, len(scaled_prices)):
        X.append(scaled_prices[i-look_back:i, 0])
        y.append(scaled_prices[i, 0])
    
    X, y = np.array(X), np.array(y)
    X = np.reshape(X, (X.shape[0], X.shape[1], 1))
    
    return X, y, scaler, scaled_prices

def build_lstm_model(input_shape):
    model = Sequential()
    model.add(LSTM(units=50, return_sequences=True, input_shape=input_shape))
    model.add(LSTM(units=50))
    model.add(Dense(units=1))
    model.compile(optimizer='adam', loss='mean_squared_error')
    return model

def predict_lstm(prices, days=5, look_back=60):
    """
    Predicts future prices. Uses LSTM if TensorFlow is available, 
    otherwise falls back to Linear Regression.
    """
    if len(prices) < look_back + 5:
        return []

    if HAS_TF:
        try:
            # 1. Prepare Data
            X, y, scaler, scaled_prices = prepare_data_lstm(prices, look_back)
            # 2. Build Model
            model = build_lstm_model((X.shape[1], 1))
            # 3. Train Model
            model.fit(X, y, epochs=5, batch_size=32, verbose=0)
            # 4. Predict
            predictions = []
            current_batch = scaled_prices[-look_back:]
            current_batch = current_batch.reshape((1, look_back, 1))
            for _ in range(days):
                pred_scaled = model.predict(current_batch, verbose=0)
                pred_price = scaler.inverse_transform(pred_scaled)[0][0]
                predictions.append(round(float(pred_price), 2))
                next_seq = np.append(current_batch[0][1:], pred_scaled)
                current_batch = next_seq.reshape((1, look_back, 1))
            return predictions
        except Exception as e:
            print(f"LSTM training failed: {e}. Falling back to Linear Regression.")
            # Fall through to Linear Regression

    # --- Linear Regression Fallback ---
    # We use the same look_back logic but with a simpler linear model
    # X = indices [0, 1, 2...], y = prices
    y = np.array(prices[-look_back:]).reshape(-1, 1)
    X = np.array(range(len(y))).reshape(-1, 1)
    
    model = LinearRegression()
    model.fit(X, y)
    
    # Predict next N steps
    last_idx = len(y) - 1
    future_X = np.array(range(last_idx + 1, last_idx + 1 + days)).reshape(-1, 1)
    future_y = model.predict(future_X)
    
    return [round(float(p[0]), 2) for p in future_y]
