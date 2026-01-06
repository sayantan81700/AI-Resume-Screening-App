import { useState } from 'react';
import './App.css';

const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000';

function App() {
  const [cvFile, setCvFile] = useState(null);
  const [jobText, setJobText] = useState('');
  const [status, setStatus] = useState('idle'); // idle | loading | error | success
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setResult(null);

    if (!cvFile) {
      setError('Please upload a CV (PDF/DOC/DOCX).');
      return;
    }
    if (!jobText.trim()) {
      setError('Please paste the job description.');
      return;
    }

    const formData = new FormData();
    formData.append('cv', cvFile);
    formData.append('job', jobText);

    setStatus('loading');
    try {
      const res = await fetch(`${API_BASE}/api/evaluate`, {
        method: 'POST',
        body: formData,
      });

      if (!res.ok) {
        const message = await res.text();
        throw new Error(message || 'Request failed');
      }

      const data = await res.json();
      setResult(data);
      setStatus('success');
    } catch (err) {
      setError(err.message || 'Something went wrong');
      setStatus('error');
    }
  };

  return (
    <div className="page">
      <header>
        <div>
          <p className="eyebrow">Recruiter Assistant</p>
          <h1>Check candidate eligibility</h1>
          <p className="subhead">
            Upload a CV and paste the job description. The backend will extract text,
            run the AI agent, and return eligibility with reasoning.
          </p>
        </div>
      </header>

      <main className="grid">
        <section className="card upload">
          <form onSubmit={handleSubmit}>
            <label className="field">
              <span>CV upload (PDF / DOC / DOCX)</span>
              <input
                type="file"
                accept=".pdf,.doc,.docx"
                onChange={(e) => setCvFile(e.target.files?.[0] || null)}
              />
              {cvFile ? (
                <p className="hint">Selected: {cvFile.name}</p>
              ) : (
                <p className="hint">Max 5-10 MB recommended.</p>
              )}
            </label>

            <label className="field">
              <span>Job description</span>
              <textarea
                rows={10}
                value={jobText}
                onChange={(e) => setJobText(e.target.value)}
                placeholder="Paste the role summary, requirements, must-have skills, and location/work auth notes."
              />
            </label>

            {error && <p className="error">{error}</p>}

            <div className="actions">
              <button type="submit" disabled={status === 'loading'}>
                {status === 'loading' ? 'Evaluating…' : 'Evaluate candidate'}
              </button>
              <span className="api-hint">
                POST {API_BASE.replace(/\/$/, '')}/api/evaluate
              </span>
            </div>
          </form>
        </section>

        <section className="card result">
          <h2>Result</h2>
          {status === 'idle' && <p className="muted">Submit a CV and job description to see eligibility.</p>}
          {status === 'loading' && <p>Running extraction + AI agent…</p>}
          {status === 'error' && <p className="error">{error}</p>}
          {status === 'success' && result && (
            <div className="result-body">
              <div className={`badge ${result.eligible ? 'yes' : 'no'}`}>
                {result.eligible ? 'Eligible' : 'Not eligible'}
              </div>
              <p className="reason">{result.reason || 'No reason provided.'}</p>
              {result.scores && (
                <div className="scores">
                  {Object.entries(result.scores).map(([key, value]) => (
                    <div key={key} className="score">
                      <span>{key}</span>
                      <strong>{value}</strong>
                    </div>
                  ))}
                </div>
              )}
              {result.rawLlM && (
                <details>
                  <summary>LLM response</summary>
                  <pre>{result.rawLlM}</pre>
                </details>
              )}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

export default App;
