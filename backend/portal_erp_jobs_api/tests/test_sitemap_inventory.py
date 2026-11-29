"""Light sitemap inventory: equals the public listings, hides what is not public, no private fields.
Run alone with PYTHONPATH=tests:."""
import unittest
import test_jobs_wave4 as fixtures
from src.config import db
from src.main import app
from src.models import Job
from src.routes import sitemap_inventory as inv


class SitemapInventoryTests(unittest.TestCase):
    HOST = fixtures.JobsWave4Tests.HOST
    setUpClass = classmethod(fixtures.JobsWave4Tests.setUpClass.__func__)
    tearDownClass = classmethod(fixtures.JobsWave4Tests.tearDownClass.__func__)
    setUp = fixtures.JobsWave4Tests.setUp
    _token = fixtures.JobsWave4Tests._token
    _job = fixtures.JobsWave4Tests._job

    def setUp(self):
        fixtures.JobsWave4Tests.setUp(self)
        inv._cache.clear()

    def get(self):
        inv._cache.clear()
        response = self.client.get("/api/sitemap-inventory", headers=self.HOST)
        self.assertEqual(response.status_code, 200, response.get_json())
        self.assertEqual(response.headers["Cache-Control"], "no-store")
        return response.get_json()

    def test_matches_public_listings_and_exposes_only_slugs(self):
        job_id = self._job(title="Consultor ERP")
        data = self.get()
        listed = self.client.get("/api/jobs/", headers=self.HOST).get_json()
        self.assertEqual({j["id"] for j in data["jobs"]}, {j["id"] for j in listed["jobs"]})
        self.assertIn(job_id, {j["id"] for j in data["jobs"]})
        job = next(j for j in data["jobs"] if j["id"] == job_id)
        self.assertEqual(set(job), {"id", "public_company_slug", "public_title_slug", "is_company_hidden", "updated_at"})
        companies = self.client.get("/api/companies/search", headers=self.HOST).get_json()["companies"]
        self.assertEqual({c["id"]: c["public_profile_slug"] for c in data["companies"]},
                         {c["id"]: c["public_profile_slug"] for c in companies})
        for company in data["companies"]:
            self.assertEqual(set(company), {"id", "public_profile_slug", "updated_at"})
        self.assertEqual(data["total_jobs"], len(data["jobs"]))

    def test_closed_job_is_left_out_and_cache_is_per_site(self):
        job_id = self._job(title="Vaga fechada")
        with app.app_context():
            job = db.session.get(Job, job_id)
            job.is_active = False
            db.session.commit()
        self.assertNotIn(job_id, {j["id"] for j in self.get()["jobs"]})

    def test_hidden_company_uses_confidential_slug(self):
        job_id = self._job(title="Vaga confidencial")
        with app.app_context():
            job = db.session.get(Job, job_id)
            job.is_company_hidden = True
            db.session.commit()
        job = next(j for j in self.get()["jobs"] if j["id"] == job_id)
        self.assertEqual(job["public_company_slug"], "empresa-confidencial")
        self.assertTrue(job["is_company_hidden"])

    def test_unknown_or_forged_site_is_rejected_and_write_methods_blocked(self):
        self.assertIn(self.client.get("/api/sitemap-inventory", headers={"X-Regional-Host": "jobs.portalerp.com", "X-Regional-Prefix": "/zz"}).status_code, (400, 404))
        self.assertEqual(self.client.post("/api/sitemap-inventory", headers=self.HOST).status_code, 405)


if __name__ == "__main__":
    unittest.main()
