"use client";

import { useState } from "react";

export default function Home() {
  const [query, setQuery] = useState("");
  const [response, setResponse] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  const workerUrl = "https://ai-tool-calling-demo.search-engines.workers.dev";

  const exampleQueries = [
    { emoji: "👥", text: "Show me the list of active users" },
    { emoji: "👥", text: "Give me 5 active users" },
    { emoji: "🏖️", text: "What is the vacation policy?" },
    { emoji: "🏠", text: "Can I work remotely?" },
    { emoji: "💰", text: "How do I submit expense reports?" },
    { emoji: "🏥", text: "Tell me about health insurance" },
  ];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!query.trim()) {
      alert("Please enter a query");
      return;
    }

    setLoading(true);
    setError(false);
    setResponse("");

    try {
      const res = await fetch(workerUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ query }),
      });

      const data = await res.json();

      if (res.ok) {
        setResponse(data.response || JSON.stringify(data, null, 2));
      } else {
        setResponse(`Error: ${data.error || "Unknown error"}`);
        setError(true);
      }
    } catch (err) {
      setResponse(`Error: ${err instanceof Error ? err.message : "Unknown error"}`);
      setError(true);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-500 via-cyan-500 to-teal-600 flex items-center justify-center p-4 sm:p-8">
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
          {/* Query Input */}
          <div>
              <div>
                  <label htmlFor="query" className="block text-sm font-semibold text-gray-900 mb-2">
                      Ask a question:
                  </label>
                  <input
                      type="text"
                      id="query"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="e.g., Show me active users"
                      className="w-full px-4 py-3 border-2 border-gray-200 rounded-lg focus:outline-none focus:border-purple-500 transition-colors text-gray-900 placeholder:text-gray-500"
                  />
              </div>
          </div>

          {/* Example Chips */}
          <div>
            <p className="text-sm font-semibold text-gray-900 mb-3">Try these examples:</p>
              <div className="flex flex-wrap gap-2">
                  {exampleQueries.map((example, index) => (
                      <button
                          key={index}
                          type="button"
                          onClick={() => setQuery(example.text)}
                          className="bg-gray-100 hover:bg-purple-600 text-gray-900 hover:text-white border border-gray-200 hover:border-purple-600 px-4 py-2 rounded-full text-sm transition-all duration-200 font-medium"
                      >
                          {example.emoji} {example.text.split(" ").slice(0, 3).join(" ")}...
                      </button>
                  ))}
              </div>
          </div>

          {/* Submit Button */}
          <button
            type="submit"
            disabled={loading}
            className="w-full bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 text-white font-semibold py-3 px-6 rounded-lg transition-all duration-200 disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {loading ? "Processing..." : "Send Query"}
          </button>
        </form>

        {/* Loading Spinner */}
        {loading && (
          <div className="mt-8 text-center">
            <div className="inline-block w-10 h-10 border-4 border-purple-200 border-t-purple-600 rounded-full animate-spin"></div>
            <p className="mt-3 text-purple-600">Processing your query...</p>
          </div>
        )}

        {/* Response */}
        {response && !loading && (
          <div className="mt-8">
            <h2 className="text-lg font-semibold text-gray-800 mb-3">Response:</h2>
            <div
              className={`p-5 rounded-lg border-l-4 ${
                error
                  ? "bg-red-50 border-red-500 text-red-800"
                  : "bg-gray-50 border-purple-500 text-gray-800"
              } whitespace-pre-wrap break-words leading-relaxed`}
            >
              {response}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}