"""Candidato do Brasil troca para o México e se candidata sem novo cadastro."""
import unittest
import test_global1_regional as g
from src.config import db
from src.models import Candidate, CandidateSite, Job, Application, SessionFamily
from src.rate_limit import auth_rate_limiter


class SwitchSiteTests(g.GlobalOneRegionalTests):
    def mx_job(self, active=True):
        with g.app.app_context():
            job = Job(company_id=self.company_id, site_id=self.mx_id, title="Consultor ERP MX", description="Descripcion valida",
                      is_active=active, status="active" if active else "inactive")
            db.session.add(job); db.session.commit(); return job.id

    def switch(self, token, prefix="/mx", body=None):
        return self.client.post("/api/auth/candidate/switch-site", headers=self.headers(prefix, token), json=body or {})

    def test_br_candidate_switches_to_mx_and_applies(self):
        br = self.login("candidate", "candidate", "/br")
        job_id = self.mx_job()
        # sem troca, o token do BR não vale no México
        r = self.client.post("/api/applications/", headers=self.headers("/mx", br["access_token"]), json={"job_id": job_id})
        self.assertEqual(r.status_code, 403)
        r = self.switch(br["access_token"])
        self.assertEqual(r.status_code, 200, r.get_json())
        data = r.get_json()
        self.assertTrue(data["first_entry"]); self.assertTrue(data["consent_required"])
        self.assertFalse(data["user"]["is_discoverable"]); self.assertEqual(data["user"]["site_code"], "MX")
        with g.app.app_context():
            cs = CandidateSite.query.filter_by(site_id=self.mx_id).one()
            self.assertFalse(cs.is_discoverable)
        r = self.client.post("/api/applications/", headers=self.headers("/mx", data["access_token"]), json={"job_id": job_id})
        self.assertEqual(r.status_code, 201, r.get_json())
        with g.app.app_context():
            app_ = Application.query.one()
            self.assertEqual(app_.site_id, self.mx_id)
            self.assertEqual(Candidate.query.count(), 1)
        # segunda troca: sem novo consentimento
        again = self.switch(br["access_token"]).get_json()
        self.assertFalse(again["first_entry"]); self.assertFalse(again["consent_required"])
        # duplicada continua 409
        r = self.client.post("/api/applications/", headers=self.headers("/mx", again["access_token"]), json={"job_id": job_id})
        self.assertEqual(r.status_code, 409)

    def test_switch_rejects_wrong_roles_inactive_sites_and_client_authority(self):
        company = self.login("owner", "company", "/br")
        self.assertEqual(self.switch(company["access_token"]).status_code, 403)
        self.assertEqual(self.client.post("/api/auth/candidate/switch-site", headers=self.headers("/mx")).status_code, 401)
        br = self.login("candidate", "candidate", "/br")
        self.assertEqual(self.switch(br["access_token"], "/us").status_code, 404)  # país inativo
        self.assertEqual(self.switch(br["access_token"], body={"site_code": "US"}).status_code, 400)
        with g.app.app_context():
            self.assertEqual(CandidateSite.query.count(), 1)

    def test_logout_in_origin_revokes_switch_and_inactive_membership_blocked(self):
        br = self.login("candidate", "candidate", "/br")
        out = self.client.post("/api/auth/logout", headers=self.headers("/br", br["access_token"]))
        self.assertEqual(out.status_code, 200)
        self.assertEqual(self.switch(br["access_token"]).status_code, 401)
        br = self.login("candidate", "candidate", "/br")
        self.switch(br["access_token"])
        with g.app.app_context():
            CandidateSite.query.filter_by(site_id=self.mx_id).one().is_active = False; db.session.commit()
        self.assertEqual(self.switch(br["access_token"]).status_code, 403)


del g.GlobalOneRegionalTests  # evita reexecutar a suíte base
if __name__ == "__main__":
    unittest.main()
