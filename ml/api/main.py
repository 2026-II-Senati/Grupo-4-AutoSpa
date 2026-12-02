
from pathlib import Path

import joblib
import pandas as pd
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

# Localizar y cargar el modelo entrenado
MODEL_PATH = (
    Path(__file__).resolve().parents[1]
    / "models"
    / "modelo_autospa_v4_final.joblib"
)

model = joblib.load(MODEL_PATH)

app = FastAPI(
    title="AutoSpa - API de Machine Learning",
    description="Predicción del tiempo total de entrega de órdenes.",
    version="1.0.0",
)


class OrderPrediction(BaseModel):
    service_id: int
    day_of_week: str
    hour_of_day: int = Field(ge=0, le=23)
    waiting_orders_at_arrival: int = Field(ge=0)
    washing_orders_at_arrival: int = Field(ge=0)


@app.get("/")
def home():
    return {
        "message": "API de predicción AutoSpa funcionando",
        "model": "Gradient Boosting optimizado",
    }


@app.post("/predict")
def predict(data: OrderPrediction):
    try:
        input_data = pd.DataFrame([{
            "service_id": data.service_id,
            "day_of_week": data.day_of_week,
            "hour_of_day": data.hour_of_day,
            "waiting_orders_at_arrival": data.waiting_orders_at_arrival,
            "washing_orders_at_arrival": data.washing_orders_at_arrival,
        }])

        prediction = float(model.predict(input_data)[0])

        return {
            "estimated_minutes": round(prediction, 2),
            "unit": "minutes",
            "model": "Gradient Boosting optimizado",
        }

    except Exception:
        raise HTTPException(
            status_code=500,
            detail="No fue posible generar la predicción.",
        )
