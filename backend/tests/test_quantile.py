"""
Regression tests for /api/run-quantile using the Engel dataset and direct
statsmodels.QuantReg reference fits.
"""
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..")))
os.environ.setdefault("INTERNAL_SECRET", "test_internal_secret")

import pandas as pd
import pytest
import statsmodels.api as sm
from fastapi.testclient import TestClient

from backend.main import app, INTERNAL_SECRET

client = TestClient(app)
HEADERS = {"x-internal-token": INTERNAL_SECRET}

ENGEL_PATH = os.path.abspath(
    os.path.join(os.path.dirname(__file__), "..", "..", "src", "lib", "econometrics", "__tests__", "fixtures", "engel.csv")
)
ENGEL = pd.read_csv(ENGEL_PATH)


@pytest.mark.parametrize("tau,vcov", [(0.25, "robust"), (0.5, "robust"), (0.75, "robust"), (0.5, "iid")])
def test_run_quantile_matches_statsmodels(tau, vcov):
    payload = {
        "data": ENGEL.to_dict(orient="records"),
        "yVar": "foodexp",
        "xVars": ["income"],
        "quantile": tau,
        "includeIntercept": True,
        "vcov": vcov,
    }
    resp = client.post("/api/run-quantile", json=payload, headers=HEADERS)
    assert resp.status_code == 200
    body = resp.json()

    X = sm.add_constant(ENGEL[["income"]].astype(float), has_constant="add")
    ref = sm.QuantReg(ENGEL["foodexp"].astype(float), X).fit(q=tau, vcov=vcov, max_iter=2000, p_tol=1e-8)

    assert body["n"] == int(ref.nobs) == 235
    assert body["df"] == int(ref.df_resid) == 233
    assert body["quantile"] == pytest.approx(tau)
    assert body["quantileSe"] == vcov
    assert body["pseudoR2"] == pytest.approx(ref.prsquared, abs=1e-5)
    assert body["rSquared"] == pytest.approx(ref.prsquared, abs=1e-5)
    assert body["isRobust"] is (vcov != "iid")
    assert len(body["residuals"]) == 235
    assert len(body["fitted"]) == 235
    assert len(body["yActual"]) == 235
    assert len(body["varCov"]) == 2

    returned = {c["variable"]: c for c in body["coefficients"]}
    assert set(returned.keys()) == {"Intercept", "income"}
    assert returned["Intercept"]["estimate"] == pytest.approx(ref.params["const"], abs=1e-4)
    assert returned["Intercept"]["stdError"] == pytest.approx(ref.bse["const"], abs=1e-4)
    assert returned["income"]["estimate"] == pytest.approx(ref.params["income"], abs=1e-4)
    assert returned["income"]["stdError"] == pytest.approx(ref.bse["income"], abs=1e-4)


def test_run_quantile_rejects_invalid_tau():
    payload = {
        "data": ENGEL.to_dict(orient="records"),
        "yVar": "foodexp",
        "xVars": ["income"],
        "quantile": 1.2,
    }
    resp = client.post("/api/run-quantile", json=payload, headers=HEADERS)
    assert resp.status_code == 422
