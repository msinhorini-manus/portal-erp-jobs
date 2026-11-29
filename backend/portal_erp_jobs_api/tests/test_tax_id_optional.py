"""Identificador fiscal (CNPJ/CUIT/RUT/NIT/RFC/NIF/EIN) opcional em todos os países.
Vazio vira NULL (nunca ''), pois a coluna é UNIQUE; duplicado continua sendo recusado."""
import unittest
import uuid
import test_jobs_wave4 as fixtures
from src.config import db
from src.main import app
from src.models import Company


class TaxIdOptionalTests(unittest.TestCase):
    HOST = fixtures.JobsWave4Tests.HOST
    setUpClass = classmethod(fixtures.JobsWave4Tests.setUpClass.__func__)
    tearDownClass = classmethod(fixtures.JobsWave4Tests.tearDownClass.__func__)
    setUp = fixtures.JobsWave4Tests.setUp
    _token = fixtures.JobsWave4Tests._token
    _headers = fixtures.JobsWave4Tests._headers
    _job = fixtures.JobsWave4Tests._job

    def register(self, **extra):
        body = {"email": f"tax-{uuid.uuid4()}@example.invalid", "password": "ValidPassword123", "trade_name": f"Fiscal {uuid.uuid4().hex[:6]}",
                "accept_terms": True, "accept_privacy": True}
        body.update(extra)
        return self.client.post("/api/auth/register/company", headers=self.HOST, json=body)

    def stored(self, response):
        cid = response.get_json()["user"]["company_id"]
        with app.app_context():
            return db.session.get(Company, cid).cnpj

    def test_register_without_tax_id_succeeds_and_stores_null(self):
        for extra in ({}, {"cnpj": ""}, {"tax_id": "   "}, {"cnpj": None}):
            r = self.register(**extra)
            self.assertEqual(r.status_code, 201, r.get_json())
            self.assertIsNone(self.stored(r))

    def test_many_companies_without_tax_id_do_not_collide(self):
        codes = [self.register().status_code for _ in range(4)]
        self.assertEqual(codes, [201] * 4)

    def test_tax_id_still_unique_and_length_limited(self):
        value = "30.123.456/0001-" + uuid.uuid4().hex[:2]
        self.assertEqual(self.register(cnpj=value).status_code, 201)
        self.assertEqual(self.register(cnpj=value).status_code, 409)
        self.assertEqual(self.register(tax_id="X" * 19).status_code, 400)
        for foreign in ("20-12345678-9", "76.123.456-K", "RFC" + uuid.uuid4().hex[:9].upper()):
            self.assertEqual(self.register(tax_id=foreign).status_code, 201, foreign)

    def test_profile_can_clear_and_conflict_is_409(self):
        mail = f"prof-{uuid.uuid4()}@example.invalid"
        value_a = "A-" + uuid.uuid4().hex[:10]
        value_b = "B-" + uuid.uuid4().hex[:10]
        a = self.register(email=mail, cnpj=value_a); self.assertEqual(a.status_code, 201, a.get_json())
        self.assertEqual(self.register(cnpj=value_b).status_code, 201)
        with app.app_context():
            company = db.session.get(Company, a.get_json()["user"]["company_id"])
            from src.models import CompanySite
            from src.models.company import CompanyStatus
            for membership in CompanySite.query.filter_by(company_id=company.id).all(): membership.status = CompanyStatus.APPROVED
            db.session.commit()
        login = self.client.post("/api/auth/login", headers=self.HOST, json={"email": mail, "password": "ValidPassword123"})
        self.assertEqual(login.status_code, 200, login.get_json())
        token = login.get_json().get("access_token") or login.get_json().get("token")
        h = {**self.HOST, "Authorization": f"Bearer {token}"}
        r = self.client.put("/api/companies/", headers=h, json={"cnpj": value_b}); self.assertEqual(r.status_code, 409, r.get_json())
        r = self.client.put("/api/companies/", headers=h, json={"cnpj": ""}); self.assertEqual(r.status_code, 200, r.get_json())
        with app.app_context(): self.assertIsNone(db.session.get(Company, a.get_json()["user"]["company_id"]).cnpj)


if __name__ == "__main__":
    unittest.main()
