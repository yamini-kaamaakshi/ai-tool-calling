'use client';

import { useState } from 'react';

interface AIResponse {
  success: boolean;
  query: string;
  response: string;
  toolsUsed?: string[];
  model?: string;
  error?: string;
}

export default function Home() {
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<AIResponse | null>(null);
  const [workerUrl, setWorkerUrl] = useState('https://cloudflare-ai-toolcalling.search-engine.workers.dev');

  const exampleQueries = [
    { emoji: "🌤️", text: 'Weather in Mumbai', query: 'What is the current weather in Mumbai?' },
    { emoji: "☁️", text: 'Weather in Berlin', query: 'Tell me the weather in Berlin, Germany' },
    { emoji: "🌡️", text: 'Weather in Dubai', query: 'How is the weather in Dubai?' },
    { emoji: "🌦️", text: 'Weather in Toronto', query: 'What is the temperature in Toronto, Canada?' },
    { emoji: "⛅", text: 'Weather in Singapore', query: 'Tell me about the weather in Singapore' },
  ];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;

    setLoading(true);
    setResult(null);

    try {
      const response = await fetch(`${workerUrl}?query=${encodeURIComponent(query)}`);
      const data: AIResponse = await response.json();
      setResult(data);
    } catch (error) {
      setResult({
        success: false,
        query: query,
        response: '',
        error: error instanceof Error ? error.message : 'Failed to connect to Worker',
      });
    } finally {
      setLoading(false);
    }
  };

  const handleExampleClick = (exampleQuery: string) => {
    setQuery(exampleQuery);
  };

  return (
    <div className="min-h-screen bg-gray-100 flex items-center justify-center p-4 sm:p-8">
      <div className="bg-white rounded-3xl shadow-2xl max-w-4xl w-full p-6 sm:p-10">
        {/* Header */}
        <div className="mb-8">
          <h1 className="text-3xl sm:text-4xl font-bold text-gray-800 mb-2">
            🤖 AI Tool Calling Demo
          </h1>
          <p className="text-gray-600 text-sm sm:text-base">
            Cloudflare Workers AI with Function Calling
          </p>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Query Input and Submit Button */}
          <div>
            <label htmlFor="query" className="block text-sm font-semibold text-gray-900 mb-2">
              Ask a question:
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                id="query"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Ask about the weather in any city..."
                className="flex-1 px-4 py-3 border-2 border-gray-200 rounded-lg hover:border-gray-400 focus:outline-none focus:border-purple-500 focus:ring-2 focus:ring-purple-200 transition-all text-gray-900 placeholder:text-gray-500"
                disabled={loading}
              />
              <button
                type="submit"
                disabled={loading || !query.trim()}
                className="bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 text-white font-semibold py-3 px-6 rounded-lg transition-all duration-200 disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {loading ? 'Processing...' : 'Send Query'}
              </button>
            </div>
          </div>

          {/* Example Chips */}
          <div>
            <p className="text-sm font-semibold text-gray-900 mb-3">Try these examples:</p>
            <div className="flex flex-wrap gap-2">
              {exampleQueries.map((example, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => handleExampleClick(example.query)}
                  className="bg-gray-100 hover:bg-blue-100 text-gray-900 border border-gray-200 hover:border-blue-300 px-4 py-2 rounded-full text-sm transition-all duration-200 font-medium"
                >
                  {example.emoji} {example.text}
                </button>
              ))}
            </div>
          </div>
        </form>

        {/* Loading Spinner */}
        {loading && (
          <div className="mt-8 text-center">
            <div className="inline-block w-10 h-10 border-4 border-purple-200 border-t-purple-600 rounded-full animate-spin"></div>
            <p className="mt-3 text-purple-600">Processing your query...</p>
          </div>
        )}

        {/* Result Display */}
        {result && !loading && (
          <div className="mt-8">
            {result.success ? (
              <>
                <h2 className="text-lg font-semibold text-gray-800 mb-3">Response:</h2>
                <div className="p-5 rounded-lg border-l-4 bg-gray-50 border-purple-500 text-gray-800 whitespace-pre-wrap break-words leading-relaxed">
                  {result.response}
                </div>
              </>
            ) : (
              <>
                <h2 className="text-lg font-semibold text-gray-800 mb-3">Response:</h2>
                <div className="p-5 rounded-lg border-l-4 bg-red-50 border-red-500 text-red-800 whitespace-pre-wrap break-words leading-relaxed">
                  Error: {result.error}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}